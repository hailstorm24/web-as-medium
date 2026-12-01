// Traffic through the day: how busy each road is right now, compared with its daily average.
//
// data/hourly.json (built by scripts/hourly.mjs from FHWA TMAS counts) gives, for each road
// class and for weekdays and weekends, the share of a road's two-way daily traffic that
// passes in each hour, separately for the direction of the morning commute ("peak") and
// the other one ("counter").
//
// A dot stands for config.dots.vehiclesPerDot vehicles a day. To show the current hour, each
// direction's dot density is scaled by
//     factor = 48 × share of the day's traffic in this hour and direction
// which averages 1 over the day and both directions (24 hours × 2 directions), so a whole
// day still shows the road's AADT. On a weekday interstate it runs from about 0.1 at 3 am
// to about 1.8 at rush hour.
//
// Hourly numbers are for whole hours (index 0 is 00:00-01:00), so they're placed at the
// middle of their hour and blended in between, which keeps the dots from jumping at :00.
import { bostonParts } from './clock.js';

// Returns { at(date) -> { [roadClass]: { peak, counter } }, peak(roadClass), dayType(date) }.
// With no data, every factor is 1 (each road shows its daily average all day).
export function createHourly(json) {
  const classes = json?.classes ?? {};
  const levelsOf = (cls, day, hour) => {
    const c = classes[cls]?.[day];
    return c ? { peak: 48 * c.peak[hour], counter: 48 * c.counter[hour] } : { peak: 1, counter: 1 };
  };

  // Highest factor a class ever reaches, either direction, either day type.
  const peaks = {};
  for (const [cls, days] of Object.entries(classes)) {
    peaks[cls] = Math.max(...Object.values(days).flatMap((d) => [...d.peak, ...d.counter]).map((v) => 48 * v));
  }

  function at(date) {
    const p = bostonParts(date);
    const hours = p.h + p.mi / 60 + p.s / 3600;
    const dow = new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay(); // 0 Sunday
    // Blend the two hourly numbers whose middles sit on either side of now. The one before
    // may belong to yesterday (just after midnight) and the one after to tomorrow.
    const x = hours - 0.5;
    const i = Math.floor(x);
    const k = x - i;
    const sample = (hour) => {
      const shift = hour < 0 ? -1 : hour > 23 ? 1 : 0;
      const day = isWeekend((dow + shift + 7) % 7) ? 'weekend' : 'weekday';
      return { day, hour: hour - shift * 24 };
    };
    const a = sample(i);
    const b = sample(i + 1);
    const out = {};
    for (const cls of Object.keys(classes)) {
      const la = levelsOf(cls, a.day, a.hour);
      const lb = levelsOf(cls, b.day, b.hour);
      out[cls] = { peak: la.peak + (lb.peak - la.peak) * k, counter: la.counter + (lb.counter - la.counter) * k };
    }
    return out;
  }

  return {
    at,
    peak: (cls) => peaks[cls] ?? 1,
    dayType: (date) => {
      const p = bostonParts(date);
      return isWeekend(new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay()) ? 'weekend' : 'weekday';
    },
  };
}

const isWeekend = (dow) => dow === 0 || dow === 6;
