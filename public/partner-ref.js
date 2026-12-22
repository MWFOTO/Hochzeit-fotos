// Paare, die über einen Partner-Link (?ref=CODE) kommen, sehen sofort, wer sie geschickt hat und was sie sparen.
(() => {
  let code = new URLSearchParams(location.search).get('ref') || '';
  if (code && /^[A-Za-z0-9-]{4,20}$/.test(code)) try { localStorage.setItem('finalsnap_ref', code.toUpperCase()); } catch {}
  if (!code) try { code = localStorage.getItem('finalsnap_ref') || ''; } catch {}
  if (!/^[A-Za-z0-9-]{4,20}$/.test(code)) return;
  const euro = cents => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100);
  fetch(`/api/partners/code/${encodeURIComponent(code)}`).then(r => r.ok ? r.json() : null).then(data => {
    if (!data) { try { localStorage.removeItem('finalsnap_ref'); } catch {} return; }
    const bar = document.createElement('p');
    bar.className = 'partner-ref-bar'; bar.setAttribute('role', 'status');
    Object.assign(bar.style, { margin: '0', padding: '10px 18px', textAlign: 'center', background: '#49d5e8', color: '#0f2a2f', fontWeight: '600', fontSize: '.95rem', lineHeight: '1.4' });
    const strong = document.createElement('strong'); strong.textContent = data.company;
    if (data.type === 'voucher') bar.append('Gutschein von ', strong, `: ${euro(data.voucherCents)} für euer Album${data.priceCents > 0 ? `, ihr zahlt nur noch ${euro(data.priceCents)} statt ${euro(data.basePriceCents)}` : ', euer erstes Album ist damit komplett bezahlt'}. Der Gutschein ${data.code} wird beim Anlegen automatisch eingelöst.`);
    else bar.append('Empfohlen von ', strong, `: Mit dem Code ${data.code} zahlt ihr für euer erstes Album ${euro(data.priceCents)} statt ${euro(data.basePriceCents)}. Der Code wird beim Anlegen automatisch übernommen.`);
    document.body.prepend(bar);
    // Preis-Hinweise auf der Startseite anpassen
    for (const node of document.querySelectorAll('.lp-price-hint strong')) if (node.textContent.trim() === euro(data.basePriceCents).replace(/\s/g, ' ') || /49,90/.test(node.textContent)) node.textContent = data.type === 'voucher' ? `${euro(data.priceCents)} mit Gutschein` : `${euro(data.priceCents)} mit Code ${data.code}`;
  }).catch(() => {});
})();
