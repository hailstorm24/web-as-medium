// The sun's height over a place, for light mode (js/daylight.js).

const rad = Math.PI / 180;

// Sun's altitude above the horizon in degrees, for an instant and a place.
// Low-precision solar position (good to a fraction of a degree), no library needed.
export function sunAltitude(date, lat, lon) {
  const d = date.getTime() / 86400000 - 10957.5;           // days since 2000-01-01 12:00 UTC
  const g = (357.529 + 0.98560028 * d) * rad;               // mean anomaly
  const q = 280.459 + 0.98564736 * d;                       // mean longitude (deg)
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad; // ecliptic longitude
  const e = (23.439 - 0.00000036 * d) * rad;                // tilt of the earth's axis
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (280.46061837 + 360.98564736629 * d) % 360;  // sidereal time (deg)
  const H = (gmst + lon) * rad - ra;                         // hour angle
  const sinAlt = Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(H);
  return Math.asin(sinAlt) / rad;
}
