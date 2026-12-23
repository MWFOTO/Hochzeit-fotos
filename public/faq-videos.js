// FAQ-Videos: Vorschaubild antippen, Video öffnet sich groß mit Ton. Lädt erst beim Antippen.
(() => {
  const dialog = document.getElementById('faq-video-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const video = dialog.querySelector('video');
  const title = dialog.querySelector('.lp-video-dialog-title');
  const next = dialog.querySelector('.lp-video-dialog-next');
  const triggers = [...document.querySelectorAll('.js-faq-video')];
  let current = -1;
  const show = index => {
    const trigger = triggers[index];
    if (!trigger) return;
    current = index;
    video.src = trigger.dataset.video;
    video.setAttribute('aria-label', trigger.dataset.title || 'Video');
    if (title) title.textContent = trigger.dataset.title || '';
    if (next) next.hidden = index >= triggers.length - 1;
    if (!dialog.open) dialog.showModal();
    video.play().catch(() => {});
  };
  triggers.forEach((trigger, index) => trigger.addEventListener('click', () => show(index)));
  next?.addEventListener('click', () => show(current + 1));
  dialog.querySelector('.lp-video-dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { video.pause(); video.removeAttribute('src'); video.load(); });
})();

// „Wer steckt dahinter?“ auf der Startseite: Video spielt direkt im Bereich, erst nach dem Antippen und mit Ton.
(() => {
  const stage = document.querySelector('.lp-intro-stage');
  if (!stage) return;
  const video = stage.querySelector('video');
  const button = stage.querySelector('.lp-intro-play');
  button.addEventListener('click', () => {
    video.controls = true;
    button.hidden = true;
    video.play().catch(() => { button.hidden = false; video.controls = false; });
  });
  video.addEventListener('ended', () => { video.controls = false; button.hidden = false; video.load(); });
})();
