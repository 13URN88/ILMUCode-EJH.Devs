function mountCampusHover(stage, eventsFor) {
  const controller = new AbortController();
  const { signal } = controller;
  const tip = document.createElement('div');
  tip.className = 'campus-tip';
  tip.hidden = true;
  stage.append(tip);

  let timer = null, hideTimer = null, current = null, activePin = null;
  const stopCycle = () => { if (timer) clearInterval(timer); timer = null; };
  const keepOpen = () => clearTimeout(hideTimer);

  function place() {
    if (!current) return;
    const width = tip.offsetWidth, height = tip.offsetHeight;
    const stageWidth = stage.clientWidth, stageHeight = stage.clientHeight;
    const [anchorX, anchorY] = current.anchor, gap = 26;
    const fitsRight = anchorX + gap + width + 8 <= stageWidth;
    const fitsLeft = anchorX - gap - width >= 8;
    const stacked = !fitsRight && !fitsLeft;
    const left = Math.max(8, Math.min(stageWidth - width - 8,
      fitsRight ? anchorX + gap : fitsLeft ? anchorX - gap - width : anchorX - width / 2));
    const top = Math.max(8, Math.min(stageHeight - height - 8, anchorY - height / 2));
    tip.classList.toggle('tip-left', !fitsRight && fitsLeft);
    tip.classList.toggle('tip-stack', stacked);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    tip.style.setProperty('--arrow-y', Math.max(14, Math.min(height - 14, anchorY - top)) + 'px');
  }

  function render() {
    if (!current) return;
    const { code, index } = current;
    const events = eventsFor(code), event = events[index], campusInfo = campus(code);
    const eventCard = event
      ? '<div class="tip-stage">' + (events.length > 1
        ? '<button type="button" class="tip-arrow" data-tip-dir="-1" aria-label="Previous event">‹</button>' : '')
        + '<a class="poster" href="?event=' + encodeURIComponent(event.id) + '#event" hidden></a>'
        + (events.length > 1
          ? '<button type="button" class="tip-arrow" data-tip-dir="1" aria-label="Next event">›</button>' : '')
        + '</div><div class="tip-info"><strong>' + esc(event.title) + '</strong><small>'
        + dateText(event.date) + ' · ' + esc(event.time) + ' MYT</small><small>'
        + esc(event.venue) + ' · ' + esc(campusInfo[2]) + '</small><a class="tip-register" href="?event='
        + encodeURIComponent(event.id) + '#event">Register ›</a></div>'
      : '<small class="empty-tip">Nothing scheduled here yet. Try another campus or clear your filters.</small>';

    tip.innerHTML = '<div class="tip-head"><strong>' + esc(campusInfo[1]) + '</strong><small>'
      + (event ? (index + 1) + ' / ' + events.length + ' upcoming ' + (events.length === 1 ? 'event' : 'events')
        : '0 upcoming events') + '</small></div>' + eventCard;
    if (event) {
      const poster = tip.querySelector('.poster');
      mountProgrammePoster(poster, event);
      poster.querySelector('img')?.addEventListener('error',place,{once:true});
    }
    tip.querySelectorAll('[data-tip-dir]').forEach(button => {
      button.onclick = () => {
        keepOpen();
        const direction = button.dataset.tipDir;
        step(Number(direction));
        tip.querySelector('[data-tip-dir="' + direction + '"]')?.focus();
      };
    });
    place();
  }

  function step(direction) {
    if (!current) return;
    const count = eventsFor(current.code).length;
    if (count < 2) return;
    current.index = (current.index + direction + count) % count;
    render();
  }

  function show(code, pin) {
    stopCycle();
    current = { code, anchor: [pin.offsetLeft, pin.offsetTop], index: 0 };
    activePin = pin;
    pin.removeAttribute('title');
    tip.hidden = false;
    render();
    timer = setInterval(() => {
      if (!tip.contains(document.activeElement)) step(1);
    }, 3500);
  }

  function hideNow() {
    clearTimeout(hideTimer);
    tip.hidden = true;
    stopCycle();
    current = null;
  }
  function hideSoon() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideNow, 250);
  }

  for (const type of ['pointerover', 'focusin']) stage.addEventListener(type, event => {
    const target = event.target.closest('[data-campus], .campus-tip');
    if (!target) return;
    keepOpen();
    if (target.classList.contains('campus-tip')) return;
    if (current && current.code === target.dataset.campus && !tip.hidden) return;
    show(target.dataset.campus, target);
  }, { signal });

  for (const type of ['pointerout', 'focusout']) stage.addEventListener(type, event => {
    const from = event.target.closest?.('[data-campus], .campus-tip');
    const next = event.relatedTarget && stage.contains(event.relatedTarget)
      ? event.relatedTarget.closest('[data-campus], .campus-tip') : null;
    if (from && !next) hideSoon();
  }, { signal });

  for (const type of ['pointerdown', 'wheel']) stage.addEventListener(type, event => {
    if (!event.target.closest('.campus-tip, [data-campus]')) hideNow();
  }, { passive: true, signal });

  stage.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const restoreFocus = tip.contains(document.activeElement);
    if (restoreFocus) activePin?.focus();
    hideNow();
  }, { signal });

  const resize = new ResizeObserver(() => {
    if (current && activePin) {
      current.anchor = [activePin.offsetLeft, activePin.offsetTop];
      place();
    }
  });
  resize.observe(stage);
  return () => {
    controller.abort();
    resize.disconnect();
    hideNow();
    tip.remove();
  };
}
