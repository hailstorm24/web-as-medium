// The page's clock, in Boston time. Light mode (js/daylight.js), traffic (js/hourly.js) and the
// debt meter (js/debt.js) all read it.
//
// URL switches (Boston time):
//   ?time=18:40        pin the clock to 6:40 pm today
//   ?date=2026-06-21   use another day (with ?time, or alone for the current time of day)
//   ?timelapse=60      play a whole day in 60 seconds (starts from ?time/?date if given)

const TZ = 'America/New_York';

// Returns { now(), moving, lapseSec, freeze(), resume() }. now() gives the page's current
// instant as a Date. freeze() stops it (the chronology view); resume() starts it again: a live
// clock jumps back to real time, a timelapse carries on from where it stopped.
export function createClock(params) {
  const real = new Date();
  const today = bostonParts(real);
  const [y, mo, d] = params.get('date')?.split('-').map(Number) ?? [today.y, today.mo, today.d];
  const [h, mi] = params.get('time')?.split(':').map(Number) ?? [today.h, today.mi];
  const pinned = params.has('time') || params.has('date');
  const start = pinned ? bostonInstant(y, mo, d, h, mi, params.has('time') ? 0 : today.s) : real;

  const lapseSec = params.has('timelapse') ? Number(params.get('timelapse')) || 60 : 0;
  let t0 = performance.now();
  let frozenAt = null; // { date, perf } while frozen
  const running = () => {
    if (lapseSec) return new Date(start.getTime() + (performance.now() - t0) * (86400 / lapseSec));
    return pinned ? start : new Date();
  };
  const now = () => (frozenAt ? frozenAt.date : running());
  return {
    now,
    moving: Boolean(lapseSec) || !pinned,
    lapseSec,
    freeze() { if (!frozenAt) frozenAt = { date: running(), perf: performance.now() }; },
    resume() {
      if (!frozenAt) return;
      t0 += performance.now() - frozenAt.perf;
      frozenAt = null;
    },
  };
}

// Made once: the traffic reads the clock every frame.
const FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export function bostonParts(date) {
  const parts = FORMAT.formatToParts(date);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour'), mi: get('minute'), s: get('second') };
}

// The instant when Boston's wall clock reads the given date and time.
export function bostonInstant(y, mo, d, h, mi, s = 0) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const p = bostonParts(new Date(guess));
  const offset = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - guess; // Boston minus UTC
  return new Date(guess - offset);
}

// "3:12 am" (or "3:12:08 am" with seconds), Boston time.
export function bostonTime(date, { seconds = false } = {}) {
  const { h, mi, s } = bostonParts(date);
  const two = (n) => String(n).padStart(2, '0');
  return `${h % 12 || 12}:${two(mi)}${seconds ? `:${two(s)}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

// "December 7, 2026", in Boston.
const DATE = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric' });
export const bostonDate = (date) => DATE.format(date);

// "EST" in winter, "EDT" in summer.
const ZONE = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'short' });
export const bostonZone = (date) => ZONE.formatToParts(date).find((p) => p.type === 'timeZoneName').value;
