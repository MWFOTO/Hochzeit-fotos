// E-Mail bestätigen (überarbeitet 15.12.2026, Claude)
// Ohne Link-Token: „Schau in dein Postfach“ mit der Adresse und „Neue E-Mail senden“.
// Mit Token (Link aus der Mail): ein Klick bestätigt, danach geht es automatisch weiter.
(() => {
  const token=location.hash.slice(1);
  history.replaceState(null,'','/verify-email');
  const button=document.getElementById('verify');
  const status=document.getElementById('verification-status');
  const resend=document.getElementById('resend-verification');
  const heading=document.querySelector('main h1');

  if(token){
    status.textContent='Ein Klick noch, dann ist deine E-Mail-Adresse bestätigt.';
    button.hidden=false;
  } else {
    heading.textContent='Schau in dein Postfach';
    status.textContent='Wir haben dir eine E-Mail geschickt. Öffne den Link darin, um dein Konto zu bestätigen – danach geht es direkt weiter.';
  }

  fetch('/api/auth/me').then(async response=>{
    if(!response.ok)return;
    const account=await response.json();
    if(account.emailVerified&&!token){location.href='/dashboard';return;}
    if(!token){
      if(account.user?.email)status.textContent=`Wir haben dir eine E-Mail an ${account.user.email} geschickt. Öffne den Link darin, um dein Konto zu bestätigen – danach geht es direkt weiter.`;
      resend.hidden=false;
    }
  }).catch(()=>{});

  resend.onclick=async()=>{
    resend.disabled=true;
    try{
      const me=await fetch('/api/auth/me');
      if(!me.ok)throw new Error('Bitte melde dich erneut an, um eine neue E-Mail anzufordern.');
      const account=await me.json();
      const response=await fetch('/api/auth/request-verification',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':account.csrf},body:'{}'});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||'Die E-Mail konnte nicht versandt werden.');
      status.textContent='Wir haben dir eine neue E-Mail geschickt. Schau auch im Spam-Ordner nach.';
    }catch(error){status.textContent=error.message||'Die E-Mail konnte nicht angefordert werden.';resend.disabled=false;}
  };

  button.onclick=async()=>{
    button.disabled=true;
    button.textContent='Wird bestätigt …';
    try{
      const headers={'Content-Type':'application/json'};
      const me=await fetch('/api/auth/me');
      if(me.ok)headers['X-CSRF-Token']=(await me.json()).csrf;
      const res=await fetch('/api/auth/verify-email',{method:'POST',headers,body:JSON.stringify({token})});
      const data=await res.json();
      if(!res.ok)throw new Error(data.error||'Die E-Mail-Adresse konnte nicht bestätigt werden.');
      heading.textContent='Geschafft!';
      status.textContent=me.ok?'Deine E-Mail-Adresse ist bestätigt. Es geht gleich weiter …':'Deine E-Mail-Adresse ist bestätigt. Melde dich jetzt an.';
      button.hidden=true;resend.hidden=true;
      setTimeout(()=>{location.href=me.ok?'/dashboard':'/login';},1200);
    }catch(error){
      const text=error.message==='Failed to fetch'?'Verbindung fehlgeschlagen. Bitte erneut versuchen.':error.message||'Verbindung fehlgeschlagen. Bitte erneut versuchen.';
      if(/ungültig|abgelaufen/i.test(text)){status.textContent=`${text} Fordere einfach eine neue E-Mail an.`;button.hidden=true;resend.hidden=false;}
      else{status.textContent=text;button.disabled=false;button.textContent='Erneut versuchen';}
    }
  };
})();
