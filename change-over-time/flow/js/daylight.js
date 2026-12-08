// Light mode by day, dark by night, on Boston's clock.
//
// The page is in day mode while the sun is above Boston's horizon (config.daylight.horizonDeg:
// -0.833°, the standard sunrise/sunset, where the sun's top edge touches the horizon after
// refraction), night mode otherwise. On load it simply starts in the right one. If the page
// is open when the sun crosses, the whole page fades to black, switches, and fades back in
// (config.daylight.fadeMs in all).
//
// The two palettes are CSS variables in style.css (:root, and :root[data-light="day"]); the
// day one is derived from the night one, see the comment there.
//
// URL switches: ?light=day or ?light=night pins a mode (for comparing them);
// ?time, ?date and ?timelapse move the clock (js/clock.js): ?date=2026-12-07&time=16:10&timelapse=600
// shows a sunset a few seconds after loading.
//
// Returns { mode, describe() }.

import { sunAltitude } from './sun.js';

export function startDaylight(config, params, clock, onChange) {
  const root = document.documentElement;
  const curtain = document.getElementById('curtain');
  const half = config.fadeMs / 2;
  root.style.setProperty('--fade-ms', `${half}ms`);

  const pinned = ['day', 'night'].includes(params.get('light')) ? params.get('light') : null;
  const altitude = () => sunAltitude(clock.now(), config.lat, config.lon);
  const modeNow = () => pinned ?? (altitude() > config.horizonDeg ? 'day' : 'night');

  const state = { mode: modeNow(), fading: false };
  root.dataset.light = state.mode;
  onChange();

  function check() {
    const next = modeNow();
    if (next === state.mode || state.fading) return;
    state.fading = true;
    curtain.classList.add('down');
    root.classList.add('dark-out'); // for the intro, which sits above the curtain
    setTimeout(() => {
      state.mode = next;
      root.dataset.light = next;
      onChange();
      curtain.classList.remove('down');
      root.classList.remove('dark-out');
      setTimeout(() => { state.fading = false; }, half);
    }, half);
  }
  if (!pinned && clock.moving) setInterval(check, config.checkMs);

  return {
    get mode() { return state.mode; },
    describe: () => `${state.mode}${pinned ? ' (pinned)' : ''} · sun ${altitude().toFixed(1)}°`,
  };
}
