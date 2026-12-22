// Dashboard-Erweiterungen: Dienstleister in eurer Nähe und Empfehlungs-Code.
(() => {
  const ref = new URLSearchParams(location.search).get('ref');
  if (ref && /^[A-Za-z0-9-]{4,20}$/.test(ref)) try { localStorage.setItem('finalsnap_ref', ref.toUpperCase()); } catch {}
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
  const euro = cents => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100);
  // Partner, die sich mit ihrer Partner-E-Mail anmelden, sehen im Menü den Link zum Partnerbereich.
  const partnerLink = document.getElementById('account-nav-partner-area');
  if (partnerLink) fetch('/api/partner/me').then(r => { if (r.ok) partnerLink.hidden = false; }).catch(() => {});
  window.finalsnapStoredReferral = () => { try { return localStorage.getItem('finalsnap_ref') || ''; } catch { return ''; } };
  window.finalsnapClearReferral = () => { try { localStorage.removeItem('finalsnap_ref'); } catch {} };

  window.finalsnapNearby = async function (mount, event, api) {
    mount.className = 'event-section nearby-partners';
    const draw = data => {
      mount.replaceChildren(el('h3', 'Dienstleister in eurer Nähe'));
      if (!data.postcode) {
        mount.append(el('p', 'Gebt die Postleitzahl eurer Location an – dann zeigen wir euch Fotograf:innen, DJs, Floristik und mehr aus eurer Region.'));
      } else if (!data.partners.length) {
        mount.append(el('p', `Für ${data.postcode} gibt es noch keine Partner. Wir bauen das Verzeichnis gerade auf.`));
      } else {
        const grid = el('div', undefined, 'partner-grid');
        for (const p of data.partners) grid.append(window.finalsnapPartnerCard ? window.finalsnapPartnerCard(p, 'h4') : el('p', p.company));
        mount.append(grid);
        const all = el('a', 'Alle Partner in der Region ansehen →'); all.href = `/partner?plz=${encodeURIComponent(data.postcode)}`; mount.append(el('p')); mount.lastChild.append(all);
      }
      const form = el('form'); const label = el('label', 'PLZ der Location'); const input = el('input'); input.inputMode = 'numeric'; input.maxLength = 5; input.pattern = '\\d{5}'; input.value = data.postcode || ''; input.autocomplete = 'postal-code'; label.append(input);
      const save = el('button', data.postcode ? 'Ändern' : 'Partner anzeigen', 'secondary'); save.type = 'submit'; const note = el('p', '', 'small'); note.setAttribute('role', 'status');
      form.append(label, save); mount.append(form, note);
      form.addEventListener('submit', async e => { e.preventDefault(); try { await api(`/api/event/${encodeURIComponent(event.id)}/location`, 'PATCH', { postcode: input.value.trim() }); load(); } catch (error) { note.textContent = error.message; } });
    };
    const load = async () => { try { draw(await api(`/api/event/${encodeURIComponent(event.id)}/partners`)); } catch { mount.hidden = true; } };
    await load();
  };

  window.finalsnapReferral = async function (mount, event, api, onChange) {
    mount.className = 'referral-box';
    let data;
    try { data = await api(`/api/event/${encodeURIComponent(event.id)}/partners`); } catch { mount.hidden = true; return; }
    const note = el('p', '', 'small'); note.setAttribute('role', 'status');
    const removeButton = (text, fn) => { const b = el('button', text, 'secondary'); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const codeForm = (labelText, buttonText) => {
      const form = el('form'); const label = el('label', labelText); const input = el('input'); input.maxLength = 24; input.autocomplete = 'off'; label.append(input);
      const go = el('button', buttonText, 'secondary'); go.type = 'submit'; form.append(label, go);
      form.addEventListener('submit', e => { e.preventDefault(); submit(input.value.trim()); });
      return { form, input };
    };
    const draw = () => {
      mount.replaceChildren();
      if (data.referral || data.voucher) {
        mount.append(el('strong', data.voucher ? 'Gutschein & Code' : 'Empfehlungs-Code'));
        if (data.voucher) {
          mount.append(el('p', `Gutschein ${data.voucher.code}${data.voucher.company ? ` von ${data.voucher.company}` : ''} über ${euro(data.voucher.amountCents)} ist eingelöst.`));
        }
        if (data.referral) mount.append(el('p', `Code ${data.referral.code} von ${data.referral.company} ist eingelöst.`));
        mount.append(el('p', `Euer Preis: ${euro(data.priceCents)} statt ${euro(data.basePriceCents)}.`));
        const row = el('div', undefined, 'actions');
        if (data.voucher) row.append(removeButton('Gutschein entfernen', () => remove()));
        else if (data.referral) row.append(removeButton('Code entfernen', () => submit('')));
        mount.append(row);
        // Gutschein zusätzlich zum Code möglich
        if (!data.voucher) {
          const more = document.createElement('details'); more.className = 'referral-toggle';
          more.append(el('summary', 'Gutschein von eurem Dienstleister?'));
          const { form } = codeForm('Gutschein-Code', 'Einlösen'); more.append(form); mount.append(more);
        }
        mount.append(note);
        return;
      }
      // Eingeklappt, damit der Kauf-Button auf dem Handy nicht unter dem Code-Feld verschwindet
      const box = document.createElement('details'); box.className = 'referral-toggle';
      box.append(el('summary', `Code oder Gutschein von Fotograf, Location & Co.?`),
        el('p', `Mit einem Partner-Code spart ihr ${euro(data.discountCents)} auf euer erstes Album. Einen Gutschein eures Dienstleisters könnt ihr hier ebenfalls einlösen.`));
      const { form, input } = codeForm('Code oder Gutschein', 'Einlösen');
      input.value = window.finalsnapStoredReferral();
      box.open = !!input.value || !!note.textContent;
      box.append(form, note); mount.append(box);
    };
    const apply = result => {
      data = { ...data, referral: result.referral, voucher: result.voucher, priceCents: result.priceCents }; note.textContent = '';
      if (result.referral || result.voucher) window.finalsnapClearReferral();
      if (result.unlocked) { mount.replaceChildren(el('strong', 'Album freigeschaltet 🎉'), el('p', 'Der Gutschein deckt den ganzen Preis. Euer Album ist bezahlt und freigeschaltet.')); if (onChange) setTimeout(() => onChange(0), 1400); return; }
      draw(); if (onChange) onChange(result.priceCents);
    };
    async function submit(code) {
      try { apply(await api(`/api/event/${encodeURIComponent(event.id)}/referral`, 'POST', { code })); }
      catch (error) { note.textContent = error.message; if (!mount.contains(note)) mount.append(note); }
    }
    async function remove() {
      try { apply(await api(`/api/event/${encodeURIComponent(event.id)}/voucher`, 'DELETE')); }
      catch (error) { note.textContent = error.message; if (!mount.contains(note)) mount.append(note); }
    }
    draw();
  };
})();
