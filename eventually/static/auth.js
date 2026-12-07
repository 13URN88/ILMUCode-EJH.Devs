const authCopy = {
  signin: ['Welcome back', 'Sign in with your email to continue.'],
  signup: ['Create your account', 'Use your email to create a student account.'],
  forgot: ['Recover your password', 'Enter the email you registered with.'],
  reset: ['Set a new password', 'Use at least 10 characters.'],
};

function setAuthMode(mode) {
  document.querySelectorAll('.form').forEach(form => form.classList.toggle('active', form.id === mode));
  const [title, intro] = authCopy[mode];
  document.querySelector('#auth-title').textContent = title;
  document.querySelector('#auth-intro').textContent = intro;
}

const authMode = document.querySelector('.form.active')?.id || 'signin';
setAuthMode(authMode);
document.querySelectorAll('[data-tab]').forEach(link => link.addEventListener('click', event => {
  event.preventDefault();
  setAuthMode(link.dataset.tab);
}));

if (authMode === 'reset') {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const token = fragment.get('type') === 'recovery' ? fragment.get('access_token') : null;
  history.replaceState(null, '', location.pathname);

  const form = document.querySelector('#reset');
  const fields = form.querySelector('fieldset');
  const error = form.querySelector('[role="alert"]');
  if (!token) {
    error.textContent = 'Open the link from your reset email, or request a new one.';
  } else {
    fields.hidden = false;
    fields.disabled = false;
    form.elements.password.focus();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]');
      if (submit.disabled) return;
      submit.disabled = true;
      error.textContent = '';
      try {
        const response = await fetch(form.action, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token },
          body: new FormData(form),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result) {
          if (response.status === 401) fields.disabled = true;
          error.textContent = result?.error || 'Could not update the password. Try again shortly.';
        } else {
          location.replace('/login?reset=' + (result.sessions_revoked ? 'complete' : 'sessions'));
        }
      } catch {
        error.textContent = 'Could not update the password. Check your connection and try again.';
      } finally {
        submit.disabled = false;
      }
    });
  }
}
