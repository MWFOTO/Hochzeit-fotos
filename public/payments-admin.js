(() => {
  let csrf;
  let allPayments=[];
  let activeFilter='all';
  let latestSummary={total:0,paid:0,open:0,unpaid:0,other:0};
  const status=document.getElementById('status');
  const root=document.getElementById('payments');
  const summaryNode=document.getElementById('payment-summary');
  const search=document.getElementById('payment-search');
  const money=cents=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(Number(cents||0)/100);
  const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  const attemptLabel={open:'Checkout offen',creating:'Checkout wird erstellt',expired:'Abgelaufen',failed:'Fehlgeschlagen',paid:'Bezahlt'};
  async function api(url,method='GET',body){
    if(method!=='GET'&&!csrf){const session=await fetch('/api/auth/me');if(session.ok)csrf=(await session.json()).csrf;}
    const response=await fetch(url,{method,headers:{...(csrf?{'X-CSRF-Token':csrf}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'Anfrage fehlgeschlagen.');return data;
  }
  function render(payment){
    const card=el('article');card.className='event-card payment-card';
    card.dataset.category=payment.status_category;
    const header=el('div');header.className='payment-card-heading';
    header.append(el('h2',payment.title||payment.event_id),el('span',payment.status_label));header.lastChild.className=`status-pill ${payment.status_category}`;
    card.append(header);
    const date=payment.event_date?new Date(`${payment.event_date}T12:00:00`).toLocaleDateString('de-DE'):'kein Veranstaltungsdatum';
    card.append(el('p',`Album ${payment.event_id} · ${payment.email||'keine Konto-E-Mail'} · ${date}`));
    const facts=el('div');facts.className='payment-facts';
    facts.append(el('strong',payment.id?`Gesamt ${money(payment.amount_cents)}`:'Keine Zahlung erfasst'));
    if(payment.id)facts.append(el('span',`Erstattet ${money(payment.refunded_cents)}`));
    if(payment.paid_at)facts.append(el('span',`Bezahlt am ${new Date(payment.paid_at).toLocaleString('de-DE')}`));
    else if(payment.latest_attempt_status)facts.append(el('span',`Letzter Versuch: ${attemptLabel[payment.latest_attempt_status]||payment.latest_attempt_status}`));
    card.append(facts);
    if(payment.stripe_invoice_id)card.append(el('p',`Stripe-Rechnung vorhanden`));
    if(payment.attempts.length)card.append(el('p',`${payment.attempts.length} Checkout-Versuch${payment.attempts.length===1?'':'e'} · ${payment.attempts.map(item=>`#${item.attempt_no} ${attemptLabel[item.status]||item.status}`).join(', ')}`));
    if(payment.id&&['paid','partially_refunded'].includes(payment.status)){
      const form=el('form');form.className='event-form payment-refund-form';
      const amountLabel=el('label','Erstattungsbetrag in Euro (leer = Restbetrag)');const amount=el('input');amount.type='number';amount.min='0.01';amount.step='0.01';amount.max=((payment.amount_cents-payment.refunded_cents)/100).toFixed(2);amountLabel.append(amount);
      const reasonLabel=el('label','Grund');const reason=el('select');for(const [value,label] of [['requested_by_customer','Kundenanfrage / Widerruf'],['duplicate','Doppelzahlung'],['fraudulent','Betrugsverdacht']]){const option=el('option',label);option.value=value;reason.append(option);}reasonLabel.append(reason);
      const noteLabel=el('label','Entscheidung und Begründung (mindestens 20 Zeichen)');const note=el('input');note.required=true;note.minLength=20;note.maxLength=1000;noteLabel.append(note);
      const submit=el('button','Erstattung über Stripe auslösen');submit.className='danger';form.append(amountLabel,reasonLabel,noteLabel,submit);
      form.onsubmit=async event=>{event.preventDefault();if(!confirm('Erstattung ausführen? Die Entscheidung wird protokolliert. Auch nach einem bestätigten Vollrefund bleibt das Album bis zum gebuchten Ablaufdatum zugänglich.'))return;submit.disabled=true;try{const data=await api(`/api/admin/payments/${encodeURIComponent(payment.id)}/refunds`,'POST',{amountCents:amount.value?Math.round(Number(amount.value)*100):undefined,reason:reason.value,note:note.value});status.textContent=`Erstattung ${data.refundId}: ${data.status}.${data.message?` ${data.message}`:''}`;await load();}catch(error){status.textContent=error.message;submit.disabled=false;}};
      card.append(form);
    }
    if(payment.events.length||payment.refunds.length){
      const history=el('details');history.className='event-section';history.append(el('summary','Zahlungsverlauf und Entscheidungen'));
      for(const item of payment.events){const line=el('p',`${new Date(item.created_at).toLocaleString('de-DE')} · ${item.event_type} · ${item.status}${item.amount_cents?` · ${money(item.amount_cents)}`:''}${item.actor_email?` · ${item.actor_email}`:''}${item.note?` · ${item.note}`:''}${item.alert_status?` · Alarm ${item.alert_status} (${item.alert_attempts} Versuch(e))${item.alert_error?`: ${item.alert_error}`:''}`:''}`);history.append(line);}
      for(const refund of payment.refunds)history.append(el('p',`Erstattung ${money(refund.amount_cents)} · ${refund.status} · ${refund.reason} · Entscheidung: ${refund.decision_note} · ${refund.actor_email}`));
      card.append(history);
    }
    return card;
  }
  function renderSummary(summary){
    latestSummary=summary;
    summaryNode.replaceChildren();
    for(const [key,label,value] of [['all','Alle Alben',summary.total],['paid','Bezahlt',summary.paid],['open','Zahlung offen',summary.open],['unpaid','Noch nicht bezahlt',summary.unpaid],['other','Erstattung / Prüfung',summary.other]]){
      const button=el('button');button.type='button';button.className=`payment-summary-card${activeFilter===key?' selected':''}`;button.setAttribute('aria-pressed',String(activeFilter===key));
      button.append(el('span',label),el('strong',String(value)));button.onclick=()=>{activeFilter=key;renderSummary(latestSummary);draw();};summaryNode.append(button);
    }
  }
  function draw(){
    root.replaceChildren();
    const query=search.value.trim().toLocaleLowerCase('de-DE');
    const visible=allPayments.filter(payment=>{
      const matchesStatus=activeFilter==='all'||payment.status_category===activeFilter;
      const haystack=`${payment.title||''} ${payment.event_id||''} ${payment.email||''}`.toLocaleLowerCase('de-DE');
      return matchesStatus&&(!query||haystack.includes(query));
    });
    if(!visible.length){root.append(el('article',allPayments.length?'Für diesen Filter gibt es keine Alben.':'Noch keine aktiven Alben vorhanden.'));return;}
    for(const payment of visible)root.append(render(payment));
  }
  async function load(){
    status.textContent='Lade Alben und Zahlungsstatus …';root.replaceChildren();
    try{
      const data=await api('/api/admin/payments');allPayments=data.payments||[];
      renderSummary(data.summary||{total:allPayments.length,paid:0,open:0,unpaid:0,other:0});
      draw();
      status.textContent=`${allPayments.length} aktive${allPayments.length===1?'s Album':' Alben'} · neueste zuerst.`;
    }catch(error){status.textContent=error.message;}
  }
  search.addEventListener('input',draw);
  document.getElementById('refresh').onclick=load;
  load();
})();
