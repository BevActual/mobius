// The Pricing page's waitlist. A "Join the waitlist" button picks its plan in the form. Sending posts the email and
// plan to the waitlist service named in the form's data-endpoint (workers/waitlist/). With no endpoint set, it opens an
// email to hello@ with the same details instead. Nothing else is sent or stored, and nothing is loaded.
const form = document.querySelector('.wl-form');
if (form) {
  const status = form.querySelector('.wl-status');
  const pick = (plan) => {
    const input = form.querySelector(`input[name="plan"][value="${plan}"]`);
    if (input) input.checked = true;
  };
  for (const a of document.querySelectorAll('a[data-plan]')) {
    a.addEventListener('click', () => pick(a.dataset.plan));
  }
  const fromQuery = new URLSearchParams(location.search).get('plan');
  if (fromQuery) pick(fromQuery);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    const endpoint = form.dataset.endpoint;
    if (!endpoint) {
      const body = `Please add me to the waitlist.\n\nPlan: ${data.plan}\nPeople: ${data.people || '1'}\nEmail: ${data.email}\n`;
      location.href = `mailto:hello@mobiusworkspace.com?subject=${encodeURIComponent('Waitlist: ' + data.plan)}&body=${encodeURIComponent(body)}`;
      status.textContent = 'Your email app should open with the details filled in. Send it and you are on the list.';
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    status.textContent = 'Adding you…';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: data.email, plan: data.plan, people: Number(data.people) || 1 }),
      });
      if (!res.ok) throw new Error(String(res.status));
      form.reset();
      status.textContent = "You're on the list. We'll email you when it opens.";
    } catch {
      status.textContent = 'That did not go through. Please try again, or email hello@mobiusworkspace.com.';
    } finally {
      button.disabled = false;
    }
  });
}
