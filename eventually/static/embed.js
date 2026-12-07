/*
 * Eventually. - Android embedded mode.
 *
 * Loaded only when landing.html detects the Android app (see the bootstrap snippet in its <head>).
 * It never changes behaviour for normal browsers. It does four things:
 *   1. Reports page, role, unread count, theme and dialog state to the native shell.
 *   2. Exposes window.EventuallyApp so the native top bar can open Settings / Notifications,
 *      refresh data and close dialogs on the Android back button.
 *   3. Switches off web-only extras that make no sense inside the app (3D map, guided tour).
 *   4. Replaces an empty My Events page with a friendly call to action.
 *
 * It relies on globals defined by app.js (render, actions, data, state, refresh, route, ...).
 * Everything is wrapped in try/catch so a mismatch can never break the page.
 */
(function () {
  "use strict";

  var bridge = window.EventuallyAndroid; // injected by the Android WebView, absent in a desktop browser
  var started = false;

  function call(method) {
    try {
      if (bridge && typeof bridge[method] === "function") {
        bridge[method].apply(bridge, Array.prototype.slice.call(arguments, 1));
      }
    } catch (e) {}
  }

  function ready() {
    try {
      return typeof render === "function" && typeof actions !== "undefined" && typeof route === "function";
    } catch (e) {
      return false;
    }
  }

  function esc(value) {
    var node = document.createElement("div");
    node.textContent = value == null ? "" : String(value);
    return node.innerHTML;
  }

  // ---- Reporting to the native shell -------------------------------------------------------
  var lastReport = "";
  function report() {
    try {
      var me = typeof data !== "undefined" && data ? data.me : null;
      var crumb = document.getElementById("crumb");
      var dlg = document.querySelector("dialog");
      var payload = {
        page: route(),
        title: crumb ? crumb.textContent : "",
        role: me ? me.role : "",
        theme: me ? me.theme : "",
        unread: me && typeof data !== "undefined" ? Number(data.unread) || 0 : 0,
        dialogOpen: !!(dlg && dlg.open),
        signedIn: !!me,
      };
      var json = JSON.stringify(payload);
      if (json === lastReport) return;
      lastReport = json;
      call("onState", json);
    } catch (e) {}
  }

  // ---- My Events empty state ---------------------------------------------------------------
  function emptyMyEvents() {
    return (
      '<section class="embed-empty" data-embed-empty>' +
      '<svg viewBox="0 0 148 148" aria-hidden="true">' +
      '<g class="tk-float">' +
      '<path class="tk-body" d="M26 42h96v22a10 10 0 0 0 0 20v22H26V84a10 10 0 0 0 0-20z"/>' +
      '<path class="tk-line" d="M92 48v52"/>' +
      '<path class="tk-spark" d="m52 62 3.2 9.8L65 75l-9.8 3.2L52 88l-3.2-9.8L39 75l9.8-3.2z"/>' +
      "</g>" +
      '<circle class="tk-spark" cx="124" cy="26" r="4"/>' +
      '<circle class="tk-spark" cx="20" cy="120" r="3"/>' +
      "</svg>" +
      "<h2>Register for an Event now!</h2>" +
      "<p>Your list is feeling a little lonely. Save an event and it will show up right here.</p>" +
      '<div class="actions">' +
      '<button type="button" class="btn primary" data-embed-discover>Browse events</button>' +
      '<button type="button" class="btn" data-action="proposal">Propose an event</button>' +
      "</div>" +
      "</section>"
    );
  }

  function shouldShowEmptyMyEvents() {
    if (route() !== "registrations") return false;
    if (typeof data === "undefined" || !data || !data.me || data.me.role !== "student") return false;
    if (typeof historyTab !== "undefined" && historyTab !== "mine") return false;
    var mine = typeof myParticipation === "function" ? myParticipation() : [];
    var organised = (typeof state !== "undefined" && state && state.events ? state.events : []).filter(function (e) {
      return e.owner === data.me.id;
    });
    return mine.length === 0 && organised.length === 0;
  }

  function afterRender() {
    try {
      var main = document.querySelector("main");
      if (main && shouldShowEmptyMyEvents()) main.innerHTML = emptyMyEvents();
    } catch (e) {}
    report();
  }

  // ---- Public API for the native shell -----------------------------------------------------
  window.EventuallyApp = {
    openSettings: function () {
      try {
        actions.settings();
      } catch (e) {}
    },
    openNotifications: function () {
      try {
        actions.notifications();
      } catch (e) {}
    },
    // Returns true when the web page consumed the back press (a dialog was closed).
    back: function () {
      try {
        var dlg = document.querySelector("dialog");
        if (dlg && dlg.open) {
          dlg.close();
          return true;
        }
      } catch (e) {}
      return false;
    },
    // Used by pull-to-refresh. Always resolves so the native spinner stops.
    refresh: function () {
      var done = function () {
        call("onRefreshed");
      };
      try {
        Promise.resolve(refresh(true)).then(done, done);
      } catch (e) {
        done();
      }
    },
    scrollTop: function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  };

  // ---- Start-up ----------------------------------------------------------------------------
  function start() {
    if (started) return;
    started = true;

    // The 3D map is hidden on Android, so use the lightweight campus list and skip mounting WebGL.
    try {
      listMode = true;
    } catch (e) {}

    // The guided tour points at the web drawer, which does not exist in the app.
    try {
      maybeStartGuide = function () {};
      startGuide = function () {};
    } catch (e) {}

    // Re-report after every render and run the My Events replacement.
    var original = render;
    render = function () {
      try {
        listMode = true;
      } catch (e) {}
      var result = original.apply(this, arguments);
      afterRender();
      return result;
    };

    // Dialog open/close affects pull-to-refresh and the back button.
    var dlg = document.querySelector("dialog");
    if (dlg) {
      dlg.addEventListener("close", report);
      new MutationObserver(report).observe(dlg, { attributes: true, attributeFilter: ["open"] });
    }

    // The unread badge is redrawn with #account on every render; watch it as a cheap second signal.
    var account = document.getElementById("account");
    if (account) new MutationObserver(report).observe(account, { childList: true, subtree: true });

    document.addEventListener("click", function (ev) {
      var target = ev.target.closest && ev.target.closest("[data-embed-discover]");
      if (!target) return;
      ev.preventDefault();
      if (bridge && typeof bridge.switchTab === "function") call("switchTab", "discover");
      else if (typeof go === "function") go("discover");
    });

    window.addEventListener("hashchange", report);
    window.addEventListener("popstate", report);

    // If the first render already happened before this script loaded, apply the changes now.
    if (typeof data !== "undefined" && data) {
      try {
        render();
      } catch (e) {}
    }
    report();
    call("onReady");
  }

  var tries = 0;
  (function wait() {
    if (ready()) return start();
    if (++tries < 200) setTimeout(wait, 50); // gives up after about 10 seconds
  })();
})();
