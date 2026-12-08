// The intro: a window over the live map explaining the piece, in the author's words (copy.js,
// under intro). It opens every time the page loads. Once closed, it's gone until the next load.
//
// It can carry the time in Boston, live: {time} and {date} in copy.js intro.time and
// intro.start, e.g. "3:12 PM" and "December 7, 2026". It's
// the page's clock, so ?time, ?date and ?timelapse move it too.
//
// URL switch: ?intro=0 skips it (handy while working on the page).

import { text, paragraphs } from './text.js';
import { bostonTime, bostonDate } from './clock.js';

export function createIntro(dialog, clock, params) {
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

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'start';
  close.addEventListener('click', () => dialog.close());

  // The time line and the button can both carry the live date and time.
  const showTime = () => {
    const now = clock.now();
    const values = { time: bostonTime(now).toUpperCase(), date: bostonDate(now) };
    time.textContent = text('intro.time', values);
    close.textContent = text('intro.start', values);
  };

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
  dialog.addEventListener('close', () => clearInterval(ticker));
  // A click on the map around the window closes it too.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  if (params.get('intro') !== '0') open();

  return { open };
}
