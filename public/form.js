const form = document.getElementById('review-form');

if (form) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const status = document.getElementById('form-status');
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = 'Sending your request…';
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams(new FormData(form)).toString(),
      });
      if (!response.ok) throw new Error('Request not saved');
      const result = await response.json();
      if (result.saved !== true) throw new Error('Request not saved');
      window.location.assign('/thank-you.html');
    } catch {
      status.textContent = 'Your request could not be sent. Please try again, or email nathan@basalcapital.xyz.';
      button.disabled = false;
    }
  });
}
