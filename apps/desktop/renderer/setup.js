// First run (and File → Change server): check an address, then save it and open the app.
const form = document.getElementById('form');
const input = document.getElementById('url');
const button = document.getElementById('connect');
const status = document.getElementById('status');

const say = (text, kind) => {
  status.textContent = text;
  status.className = `status ${kind ?? ''}`;
};

window.slsSetup.get().then((s) => {
  if (s && s.serverUrl) input.value = s.serverUrl;
  input.focus();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  button.disabled = true;
  say('Checking the server…');
  try {
    const checked = await window.slsSetup.test(input.value);
    if (!checked.ok) {
      say(checked.error, 'error');
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    say(`Connected to ${checked.origin}. Opening…`, 'ok');
    await window.slsSetup.save(checked.origin);
  } finally {
    button.disabled = false;
  }
});
