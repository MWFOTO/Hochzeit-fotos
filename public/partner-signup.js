(() => {
  const form = document.getElementById('partner-form'), status = document.getElementById('status'), submit = document.getElementById('submit');
  const description = document.getElementById('description'), count = document.getElementById('description-count');
  description.addEventListener('input', () => { count.textContent = description.value.length; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const invalid = [...form.querySelectorAll('[required]')].find(input => input.type === 'checkbox' ? !input.checked : !input.value.trim());
    if (invalid) { status.textContent = invalid.type === 'checkbox' ? 'Bitte bestätige die Veröffentlichung deines Eintrags.' : 'Bitte fülle alle Pflichtfelder (*) aus.'; invalid.focus(); return; }
    if (!/^\d{5}$/.test(form.postcode.value.trim())) { status.textContent = 'Bitte eine fünfstellige Postleitzahl angeben.'; form.postcode.focus(); return; }
    const data = new FormData(form); data.set('consent', 'true'); if (!form.logo.files.length) data.delete('logo');
    submit.disabled = true; status.textContent = 'Wird gesendet …';
    try {
      const res = await fetch('/api/partners/signup', { method: 'POST', body: data }); const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Die Anmeldung konnte nicht gesendet werden.');
      form.replaceChildren(Object.assign(document.createElement('p'), { className: 'full', textContent: result.message || 'Danke für deine Anmeldung!' }));
    } catch (error) { status.textContent = error.message; submit.disabled = false; }
  });
})();
(() => {
  const form = document.getElementById('partner-info-form'); if (!form) return;
  const status = document.getElementById('info-status'), submit = document.getElementById('info-submit');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (form.company.value.trim().length < 2) { status.textContent = 'Bitte den Namen deines Unternehmens angeben.'; form.company.focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.value.trim())) { status.textContent = 'Bitte eine gültige E-Mail-Adresse angeben.'; form.email.focus(); return; }
    submit.disabled = true; status.textContent = 'Wird gesendet …';
    const body = { company: form.company.value, contactName: form.contactName.value, email: form.email.value, website_confirm: form.website_confirm.value, updates: form.updates.checked };
    try {
      const res = await fetch('/api/partners/info-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Die Anfrage konnte nicht gesendet werden.');
      const note = Object.assign(document.createElement('p'), { className: 'full partner-info-done', textContent: result.message || 'Danke! Die Partnerinfos sind unterwegs.' });
      if (body.updates) note.textContent += ' Für die Neuigkeiten bekommst du zusätzlich einen Bestätigungslink.';
      form.replaceChildren(note);
    } catch (error) { status.textContent = error.message; submit.disabled = false; }
  });
})();
