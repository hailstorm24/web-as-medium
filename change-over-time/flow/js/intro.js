// The intro: a window over the live map explaining the piece, in the author's words (copy.js,
// under intro). It opens on a browser's first visit; after it's closed it stays closed on
// later visits (remembered in localStorage), and a button bottom left brings it back.
//
// It can carry the time in Boston, live: {time} in copy.js intro.time, e.g. "3:12 am". It's
// the page's clock, so ?time, ?date and ?timelapse move it too.
//
// URL switch: ?intro=1 opens it even if it's been seen, ?intro=0 never opens it on its own.

import { text, paragraphs } from './text.js';
import { bostonParts } from './clock.js';

// "3:12 am"
function bostonTime(date) {
  const { h, mi } = bostonParts(date);
  return `${h % 12 || 12}:${String(mi).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

export function createIntro(dialog, reopenButton, config, clock, params) {
  const seen = () => {
    try { return localStorage.getItem(config.storageKey) === '1'; } catch { return false; }
  };
  const remember = () => {
    try { localStorage.setItem(config.storageKey, '1'); } catch { /* private mode: ask again next time */ }
  };

  // ---------- contents ----------

  const title = text('intro.title');
  const body = document.createElement('div');
  body.className = 'body';
  for (const p of paragraphs('intro.body')) {
    const el = document.createElement('p');
    el.textContent = p;
    body.append(el);
  }
  const time = document.createElement('p');
  time.className = 'time';
  const showTime = () => { time.textContent = text('intro.time', { time: bostonTime(clock.now()) }); };

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'start';
  close.textContent = text('intro.start');
  close.addEventListener('click', () => dialog.close());

  dialog.replaceChildren();
  if (title) {
    const h1 = document.createElement('h1');
    h1.id = 'intro-title';
    h1.textContent = title;
    dialog.append(h1);
    dialog.setAttribute('aria-labelledby', h1.id);
  } else {
    dialog.setAttribute('aria-label', text('intro.label'));
  }
  dialog.append(body, time, close);

  // ---------- open and close ----------

  let ticker = null;
  function open() {
    if (dialog.open) return;
    showTime();
    ticker = setInterval(showTime, 1000);
    dialog.showModal();
    close.focus();
  }
  dialog.addEventListener('close', () => {
    clearInterval(ticker);
    remember();
    reopenButton.focus({ preventScroll: true });
  });
  // A click on the map around the window closes it too.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  reopenButton.textContent = text('intro.reopen');
  reopenButton.hidden = false;
  reopenButton.addEventListener('click', open);

  const forced = params.get('intro');
  if (forced === '1' || (forced !== '0' && !seen())) open();

  return { open };
}
