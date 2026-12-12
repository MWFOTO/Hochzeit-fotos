(() => {
  const token=location.hash.slice(1);
  history.replaceState(null,'','/verify-email');
  const button=document.getElementById('verify');
  const status=document.getElementById('verification-status');
  const resend=document.getElementById('resend-verification');
  if(new URLSearchParams(location.search).get('required')==='1'){
    status.textContent='Bestätige deine E-Mail-Adresse, um dein Konto zu nutzen. Prüfe dein Postfach oder fordere eine neue Bestätigungsmail an.';
    resend.hidden=false;
  }
  fetch('/api/auth/me').then(async response=>{
    if(!response.ok)return;
    const account=await response.json();
    if(!account.emailVerified)resend.hidden=false;
  }).catch(()=>{});
  resend.onclick=async()=>{
    resend.disabled=true;
    try{
      const me=await fetch('/api/auth/me');
      if(!me.ok)throw new Error('Bitte melde dich erneut an, um eine Bestätigungsmail anzufordern.');
      const account=await me.json();
      const response=await fetch('/api/auth/request-verification',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':account.csrf},body:'{}'});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||'Die Bestätigungsmail konnte nicht versandt werden.');
      status.textContent='Eine neue Bestätigungsmail wurde angefordert. Bitte prüfe auch deinen Spamordner.';
    }catch(error){status.textContent=error.message||'Die Bestätigungsmail konnte nicht angefordert werden.';resend.disabled=false;}
  };
  button.onclick=async()=>{
    button.disabled=true;
    button.textContent='Wird bestätigt …';
    status.textContent='Deine E-Mail-Adresse wird bestätigt …';
    try{
      const headers={'Content-Type':'application/json'};
      const me=await fetch('/api/auth/me');
      if(me.ok)headers['X-CSRF-Token']=(await me.json()).csrf;
      const res=await fetch('/api/auth/verify-email',{method:'POST',headers,body:JSON.stringify({token})});
      const data=await res.json();
      if(!res.ok)throw new Error(data.error||'Die E-Mail-Adresse konnte nicht bestätigt werden.');
      status.textContent='Deine E-Mail-Adresse ist bestätigt. Du kannst jetzt dein Konto öffnen.';
      button.hidden=true;
    }catch(error){
      status.textContent=error.message==='Failed to fetch'?'Verbindung fehlgeschlagen. Bitte erneut versuchen.':error.message||'Verbindung fehlgeschlagen. Bitte erneut versuchen.';
      button.disabled=false;
      button.textContent='Erneut versuchen';
    }
  };
})();
