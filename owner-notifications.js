// Kurze Info-Mails an den Betreiber (Matthias): neue Registrierung und
// eingegangene Zahlung, jeweils mit einer kleinen Übersicht (heute / Monat / gesamt).
// Der Versand blockiert nie die eigentliche Anfrage und darf nie einen Fehler
// an Kunden durchreichen. Keine Passwörter, Tokens oder Zahlungsdetails in der Mail.

const BERLIN_DAY=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});

const BERLIN_OFFSET=new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Berlin',timeZoneName:'shortOffset'});
const berlinOffsetMs=ts=>{const name=BERLIN_OFFSET.formatToParts(new Date(ts)).find(part=>part.type==='timeZoneName')?.value||'GMT';const match=/GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name);return match?(match[1]==='-'?-1:1)*(Number(match[2])*60+Number(match[3]||0))*60000:0;};

// Beginn des heutigen Tages bzw. Monats in Berlin als Zeitstempel (ms).
function berlinStart(now,unit){
  const [y,m,d]=BERLIN_DAY.format(new Date(now)).split('-').map(Number);
  const midnightUtc=Date.UTC(y,m-1,unit==='month'?1:d);
  return midnightUtc-berlinOffsetMs(midnightUtc);
}

const euro=cents=>`${(Number(cents||0)/100).toFixed(2).replace('.',',')} €`;
const when=ts=>new Date(ts).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin'});

function createOwnerNotifier({cfg={},db,mailer,fallbackRecipients=[],baseOrigin='',now=()=>Date.now()}){
  const recipient=String(cfg.OWNER_NOTIFY_EMAIL||cfg.PAYMENT_ALERT_EMAIL||fallbackRecipients[0]||cfg.BREVO_SENDER_EMAIL||'').trim();
  const enabled=cfg.OWNER_NOTIFICATIONS!=='0'&&!!recipient&&!!mailer;

  function registrationStats(){
    const t=now(),today=berlinStart(t,'day'),month=berlinStart(t,'month');
    const count=since=>db.prepare('SELECT COUNT(*) n FROM users WHERE created_at>=?').get(since).n;
    return {today:count(today),month:count(month),total:db.prepare('SELECT COUNT(*) n FROM users').get().n};
  }
  function paymentStats(){
    const t=now(),today=berlinStart(t,'day'),month=berlinStart(t,'month');
    const sum=since=>db.prepare("SELECT COUNT(*) n,COALESCE(SUM(amount_cents),0) cents FROM payments WHERE paid_at>=? AND status IN ('paid','partially_refunded')").get(since);
    return {today:sum(today),month:sum(month),total:sum(0)};
  }
  const send=(subject,lines)=>{
    if(!enabled)return Promise.resolve(false);
    return Promise.resolve().then(()=>mailer({to:recipient,subject,text:lines.filter(line=>line!==null).join('\n')})).then(()=>true).catch(error=>{console.error('Betreiber-Info konnte nicht versendet werden:',String(error?.message||error));return false;});
  };

  return {
    enabled,
    recipient,
    registration({email,createdAt=now()}){
      if(!enabled)return Promise.resolve(false);
      let stats;
      try{stats=registrationStats();}catch{stats=null;}
      return send('FinalSnap: Neue Registrierung',[
        'Neues Veranstalterkonto bei FinalSnap.',
        '',
        `E-Mail: ${email}`,
        `Zeitpunkt: ${when(createdAt)} Uhr`,
        '',
        stats?'Übersicht Registrierungen':null,
        stats?`Heute: ${stats.today} · Dieser Monat: ${stats.month} · Gesamt: ${stats.total}`:null,
        '',
        baseOrigin?`Zahlungsübersicht: ${baseOrigin}/ops/payments`:null
      ]);
    },
    payment({paymentId}){
      if(!enabled)return Promise.resolve(false);
      let row,stats;
      try{
        row=db.prepare('SELECT p.amount_cents,p.customer_type,p.paid_at,e.id album_id,e.title,e.event_date,e.email FROM payments p JOIN events e ON e.id=p.event_id WHERE p.id=?').get(paymentId);
        stats=paymentStats();
      }catch{row=null;}
      if(!row)return Promise.resolve(false);
      const title=String(row.title||'').replace(/\s*\n\s*/g,' – ');
      return send(`FinalSnap: Zahlung eingegangen (${euro(row.amount_cents)})`,[
        'Eine Zahlung ist eingegangen, das Album ist freigeschaltet.',
        '',
        `Betrag: ${euro(row.amount_cents)}`,
        `Album: ${title||row.album_id} (${row.album_id})`,
        row.event_date?`Datum der Feier: ${row.event_date}`:null,
        `Kunde: ${row.email||'–'}${row.customer_type==='business'?' (Unternehmen)':''}`,
        `Bezahlt: ${when(row.paid_at||now())} Uhr`,
        '',
        stats?'Übersicht Zahlungen':null,
        stats?`Heute: ${stats.today.n} (${euro(stats.today.cents)}) · Dieser Monat: ${stats.month.n} (${euro(stats.month.cents)}) · Gesamt: ${stats.total.n} (${euro(stats.total.cents)})`:null,
        '',
        baseOrigin?`Zahlungsübersicht: ${baseOrigin}/ops/payments`:null
      ]);
    }
  };
}

module.exports={createOwnerNotifier,berlinStart};
