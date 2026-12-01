// Colors that follow the sun over Boston, worked out from physics.
//
// Every update:
//   1. sunAltitude() finds how high the sun is over Boston (degrees).
//   2. daylight() models the light falling on the ground, wavelength by wavelength (380-780 nm):
//        - the sun as a 5778 K black body
//        - direct sunlight, dimmed by the air it passes through: Rayleigh scattering (∝ λ^-4,
//          why the sky is blue and low sun is red), haze (Ångström law) and ozone (Chappuis
//          band, why twilight turns blue). Path length from the Kasten-Young air-mass formula.
//        - skylight: sunlight scattered once on its way down (single-scattering integral)
//        - after sunset: light scattered by the sunlit air above the earth's shadow
//      The spectrum becomes a color with the CIE 1931 color-matching functions. Brightness
//      above the horizon comes from the same model; below it, from measured twilight
//      illuminance (3.4 lux at -6°, 0.008 lux at -12°), since twilight is lit mostly by
//      multiple scattering, which a single-scattering model gets badly wrong.
//   3. Each surface reflects that light. Land is gray (18% reflectance), roads are asphalt
//      (8%), water is a mirror for the sky (2% Fresnel reflection) plus light coming back
//      out of the water (red absorbed first). A photoreceptor-style response curve
//      (Naka-Rushton) turns lux into screen brightness, and it adds to the night colors in
//      style.css, which stand for the city's own lights.
//   4. Dots, stations and secondary text are not lit by the sun: each keeps the contrast
//      against the land that it has in the night palette (as far as the screen allows),
//      switching from lighter to darker than the land when the land passes mid-gray.
//   5. The colors go into the CSS variables (--bg, --water, --dot, ...) that the page and
//      render.js already use.
//
// Testing (URL switches; ?time, ?date and ?timelapse set the clock, see js/clock.js):
//   ?sky=0             off: the fixed night colors from style.css
//   ?debug             the status line shows Boston time, the sun's altitude and the light level

import { bostonClock } from './clock.js';

const rad = Math.PI / 180;

// ---------- the sun ----------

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

// ---------- light: the atmosphere ----------

const WL = [];
for (let l = 380; l <= 780; l += 5) WL.push(l);

// CIE 1931 color-matching functions, multi-lobe Gaussian fit (Wyman, Sloan & Shirley 2013).
const lobe = (l, mu, s1, s2) => Math.exp(-0.5 * ((l - mu) / (l < mu ? s1 : s2)) ** 2);
const CMF = WL.map((l) => [
  1.056 * lobe(l, 599.8, 37.9, 31) + 0.362 * lobe(l, 442, 16, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
  0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
  1.217 * lobe(l, 437, 11.8, 36) + 0.681 * lobe(l, 459, 26, 13.8),
]);

// Sunlight above the atmosphere: black body at the sun's surface temperature.
const SUN = WL.map((l) => {
  const m = l * 1e-9;
  return 1 / (m ** 5 * (Math.exp(0.014388 / (m * 5778)) - 1));
});

// Vertical optical depths of a clear coastal-city atmosphere.
const AIR = WL.map((l) => {
  const um = l / 1000;
  const rayleigh = 0.008569 * um ** -4 * (1 + 0.0113 * um ** -2 + 0.00013 * um ** -4); // Hansen & Travis
  const haze = 0.1 * um ** -1.3;                                    // Ångström: turbidity 0.1, exponent 1.3
  const ozone = 0.3 * 0.12 * Math.exp(-0.5 * ((l - 600) / 50) ** 2); // 300 DU, Chappuis band
  return {
    ext: rayleigh + haze,                    // light lost from a beam
    scatterDown: 0.5 * rayleigh + 0.8 * 0.9 * haze, // light scattered toward the ground (haze scatters forward)
    ozone,
  };
});

const DIFFUSIVITY = 1.66; // skylight arrives from all directions: mean path ≈ 1.66 × vertical
const EARTH_KM = 6371;
const SCALE_HEIGHT_KM = 8;

// Air mass: how many atmospheres thick the path to the sun is (Kasten & Young 1989).
function airMass(alt) {
  const z = 90 - Math.max(alt, 0);
  return 1 / (Math.cos(z * rad) + 0.50572 * (96.07995 - z) ** -1.6364);
}

// Light on flat ground with the sun above the horizon: direct sun + single-scattered skylight.
function daySpectrum(alt) {
  const m = airMass(alt);
  const mu = Math.max(Math.sin(alt * rad), 0);
  return WL.map((_, i) => {
    const { ext, scatterDown, ozone } = AIR[i];
    const direct = Math.exp(-m * (ext + ozone)) * mu;
    // Light scattered at each depth s of the atmosphere: dimmed by m·τ·s on the way in and by
    // 1.66·τ·(1-s) on the way down. Integrated over s from 0 to 1.
    const k = DIFFUSIVITY;
    const path = Math.abs(m - k) < 1e-6
      ? Math.exp(-k * ext)
      : (Math.exp(-k * ext) - Math.exp(-m * ext)) / (ext * (m - k));
    const sky = Math.exp(-m * ozone) * scatterDown * path / m;
    return SUN[i] * (direct + sky);
  });
}

// Twilight: the ground sees only air above the earth's shadow, lit by sunlight that skimmed
// the earth. Adds up light scattered at each height above the shadow.
function twilightSpectrum(depression) {
  const shadowKm = EARTH_KM * (1 / Math.cos(depression * rad) - 1);
  const out = WL.map(() => 0);
  const H = SCALE_HEIGHT_KM;
  // Distance along a skimming ray from its lowest point to where it reaches height r.
  const reach = (r, t) => Math.sqrt(2 * EARTH_KM * Math.max(r - t, 0));
  for (let z = shadowKm; z < shadowKm + 60; z += 1) {
    const density = Math.exp(-z / H);
    // The ray lighting air at height z (overhead) came past the earth lowest at height t.
    const t = (EARTH_KM + z) * Math.cos(depression * rad) - EARTH_KM;
    // Air on the way: in to t, then back up to z. 19 = half the air mass of a horizontal path.
    const grazing = 19 * (2 * Math.exp(-t / H) - density);
    // Ozone layer, 15-35 km thick (20 km): the shallow ray spends a long way inside it.
    const lo = Math.max(15, t);
    const inOzone = (reach(35, t) - reach(lo, t)) + Math.max(0, reach(Math.min(35, z), t) - reach(lo, t));
    const below = Math.min(Math.max((z - 15) / 20, 0), 1); // share of the layer the scattered light falls back through
    const ozonePath = inOzone / 20 + below;
    for (let i = 0; i < WL.length; i++) {
      const { ext, scatterDown, ozone } = AIR[i];
      out[i] += SUN[i] * density * scatterDown
        * Math.exp(-grazing * ext - ozonePath * ozone - DIFFUSIVITY * ext * (1 - density));
    }
  }
  return out;
}

const toXYZ = (spec) => {
  const xyz = [0, 0, 0];
  spec.forEach((e, i) => { for (let c = 0; c < 3; c++) xyz[c] += e * CMF[i][c]; });
  return xyz;
};
const xyzToLinear = ([X, Y, Z]) => [
  3.2406 * X - 1.5372 * Y - 0.4986 * Z,
  -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
  0.0557 * X - 0.204 * Y + 1.057 * Z,
];

// Illuminance on the ground. Single scattering gets the color right but misses most of the
// skylight when the sun is low (18 lux at sunset instead of ~800), so the amount comes from
// measurements instead:
//   sun up: IES clear-sky daylight model (IES Lighting Handbook): direct normal
//     127.5 klux · e^(-0.21 · air mass), plus sky on flat ground 0.8 + 15.5·√sin(alt) klux.
//   sun down: measured twilight, relative to sunset: 3.4 lux at -6°, 0.008 at -12°, 0.0007 at -18°.
function clearSkyLux(alt) {
  const s = Math.sin(Math.max(alt, 0) * rad);
  return 127500 * Math.exp(-0.21 * airMass(alt)) * s + 800 + 15500 * Math.sqrt(s);
}
const TWILIGHT_LOG = [[0, 0], [6, -2.37], [12, -5], [18, -6.06]];
function twilightFactor(depression) {
  for (let j = 1; j < TWILIGHT_LOG.length; j++) {
    const [d1, v1] = TWILIGHT_LOG[j];
    if (depression <= d1) {
      const [d0, v0] = TWILIGHT_LOG[j - 1];
      return 10 ** (v0 + ((v1 - v0) * (depression - d0)) / (d1 - d0));
    }
  }
  return 10 ** TWILIGHT_LOG.at(-1)[1];
}

const HORIZON = toXYZ(daySpectrum(0));

// Light on the ground for a sun altitude: { lux, sky, global }, where sky and global are
// linear-sRGB colors scaled to luminance 1 (sky = skylight only, global = sun + sky).
export function daylight(alt) {
  if (alt >= 0) {
    const m = airMass(alt);
    const spec = daySpectrum(alt);
    const skyOnly = WL.map((_, i) => spec[i] - SUN[i] * Math.exp(-m * (AIR[i].ext + AIR[i].ozone)) * Math.max(Math.sin(alt * rad), 0));
    const xyz = toXYZ(spec);
    return { lux: clearSkyLux(alt), global: unit(xyz), sky: unit(toXYZ(skyOnly)) };
  }
  const depression = -alt;
  // Past -18° it is full night and the color no longer matters; deeper than that the light
  // is too faint to compute at all (it rounds to zero), so hold the -18° color.
  const color = unit(toXYZ(twilightSpectrum(Math.min(depression, 18))));
  // Ease from the daytime skylight color into the twilight one over the first degree.
  const t = Math.min(depression, 1);
  const horizon = unit(HORIZON);
  const mixed = horizon.map((v, c) => v + (color[c] - v) * t);
  const lux = clearSkyLux(0) * twilightFactor(depression);
  return { lux, global: mixed, sky: mixed };
}
// Colors are white-balanced to full daylight (sun overhead), like a camera set to "daylight":
// noon light is neutral, low sun is warm, twilight is blue.
function unit(xyz) {
  if (!(xyz[1] > 0)) return [1, 1, 1]; // no light at all: any color will do
  return xyzToLinear(xyz.map((v) => v / xyz[1])).map((v, c) => v / WHITE[c]);
}
const WHITE = (() => {
  const xyz = toXYZ(daySpectrum(90));
  return xyzToLinear(xyz.map((v) => v / xyz[1]));
})();

// ---------- surfaces ----------

// Fraction of light each surface reflects, per linear-sRGB channel.
const LAND_ALBEDO = 0.18;    // mixed city and trees, as neutral gray
const ROAD_ALBEDO = 0.08;    // asphalt
const WATER_FRESNEL = 0.02;  // ((1.33 - 1) / (1.33 + 1))^2: mirror reflection of the sky, seen from above
// Light that comes back out of the water: water absorbs red first (≈ 0.35/m at 650 nm),
// over about 3 m of round trip in a harbor. Evaluated at the sRGB primaries' wavelengths.
const WATER_BODY = [611, 549, 465].map((l) => 0.03 * Math.exp(-3 * 0.35 * Math.exp((l - 650) / 57)));

// Screen brightness for an illuminance: photoreceptor response (Naka-Rushton), like film
// that never fully saturates. Half response at 300 lux; full daylight ≈ 1.
const response = (lux) => {
  const r = (lux / 300) ** 0.73;
  return r / (1 + r);
};
// Daylight on 18% gray maps to screen luminance 0.72 (pale, not white).
const GAIN = 0.72 / LAND_ALBEDO;

// Dots on light land: deep red (taillights by day, amber headlights by night). Amber-brown on
// cream differs mostly along yellow-blue, which the eye barely resolves in a 1.4 px dot;
// red differs along red-green, which it does.
const DAY_DOT = '#8a0509';

// Night colors (style.css), standing for the city's own light; daylight adds to them.
const NIGHT = { land: '#26262a', water: '#111114', road: '#34312a', dot: '#f2b441', station: '#7fc6d9', muted: '#9a9384' };

export function paletteAt(altitude) {
  const light = daylight(altitude);
  const lit = (night, reflect) => {
    const base = hexToLinear(night);
    return base.map((v, c) => v + response(light.lux) * GAIN * reflect(c));
  };
  const land = lit(NIGHT.land, (c) => LAND_ALBEDO * light.global[c]);
  const road = lit(NIGHT.road, (c) => ROAD_ALBEDO * light.global[c]);
  const water = lit(NIGHT.water, (c) => WATER_FRESNEL * light.sky[c] + WATER_BODY[c] * light.global[c]);

  const landY = luminance(land);
  const dot = keepContrast(NIGHT.dot, landY, DAY_DOT);
  const station = keepContrast(NIGHT.station, landY);

  return {
    '--bg': linearToHex(land),
    '--water': linearToHex(water),
    '--road': linearToHex(road),
    '--dot': dot,
    '--station': station,
    '--station-dim': station + '59', // 35% alpha
    '--muted': keepContrast(NIGHT.muted, landY),
    lux: light.lux,
  };
}

// ---------- contrast ----------

// WCAG contrast ratio between two luminances.
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const NIGHT_LAND_Y = luminance(hexToLinear(NIGHT.land));

// A color whose contrast with the land matches the contrast `night` has in the night palette,
// or as close as the color allows. It sits on whichever side of the land (lighter or darker)
// gives more contrast; around the switch in twilight, contrast dips for a few minutes.
//   Lighter side: the hue of `night`, never lighter than `night` itself.
//   Darker side: the hue of `dark` (defaults to `night`'s), never so dark that it keeps less
//     than KEEP_CHROMA of its color. So amber dots never turn cream, white or black.
const KEEP_CHROMA = 0.6;
function keepContrast(night, landY, dark = night) {
  const nightLin = hexToLinear(night);
  const lightest = luminance(nightLin);
  const target = contrast(lightest, NIGHT_LAND_Y);
  const [nightL, nightC, nightH] = linearToOklch(nightLin);
  const [, darkC, darkH] = linearToOklch(hexToLinear(dark));
  const [darkMinL, darkMaxL] = colorfulRange(darkC, darkH);
  const darkest = luminance(oklchToLinear(darkMinL, darkC, darkH));

  const best = (y) => Math.min(target, contrast(y, landY));
  const lighter = (lightest > landY ? best(lightest) : 0) >= (darkest < landY ? best(darkest) : 0);
  const want = lighter
    ? Math.min(lightest, (landY + 0.05) * target - 0.05)
    : Math.max(darkest, (landY + 0.05) / target - 0.05);
  const [C, h, lo0, hi0] = lighter
    ? [nightC, nightH, colorfulRange(nightC, nightH)[0], nightL]
    : [darkC, darkH, darkMinL, darkMaxL];

  // Find the OKLCH lightness that gives that luminance, keeping hue and as much chroma as fits.
  let lo = lo0;
  let hi = hi0;
  for (let n = 0; n < 30; n++) {
    const mid = (lo + hi) / 2;
    if (luminance(oklchToLinear(mid, C, h)) < want) lo = mid; else hi = mid;
  }
  return linearToHex(oklchToLinear((lo + hi) / 2, C, h));
}

// Lightness range in which a hue keeps KEEP_CHROMA of its chroma on screen.
const ranges = new Map();
function colorfulRange(C, h) {
  const key = `${C.toFixed(4)}:${h.toFixed(1)}`;
  if (!ranges.has(key)) {
    const c = C * KEEP_CHROMA;
    const fits = (L) => oklabToLinear(L, c * Math.cos(h * rad), c * Math.sin(h * rad)).every((x) => x >= 0 && x <= 1);
    let min = 1;
    let max = 0;
    for (let L = 0; L <= 1; L += 0.002) if (fits(L)) { min = Math.min(min, L); max = Math.max(max, L); }
    ranges.set(key, [min, max]);
  }
  return ranges.get(key);
}

// ---------- color conversions ----------

function luminance([r, g, b]) { return 0.2126 * clamp01(r) + 0.7152 * clamp01(g) + 0.0722 * clamp01(b); }
function clamp01(x) { return Math.min(1, Math.max(0, x)); }
function toLinear(v) { return (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }
function toGamma(x) { return (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055); }

function hexToLinear(hex) {
  return [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
}
function linearToHex(rgb) {
  return '#' + rgb.map((x) => Math.round(toGamma(clamp01(x)) * 255).toString(16).padStart(2, '0')).join('');
}

// OKLCH -> linear sRGB. Out-of-gamut colors lose chroma (same lightness and hue) until they fit.
function oklchToLinear(L, C, h) {
  for (let c = C; ; c *= 0.9) {
    const rgb = oklabToLinear(L, c * Math.cos(h * rad), c * Math.sin(h * rad));
    if (c < 1e-4 || rgb.every((x) => x >= -1e-4 && x <= 1 + 1e-4)) return rgb.map(clamp01);
  }
}
function oklabToLinear(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
function linearToOklch([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) / rad) + 360) % 360];
}

// ---------- running it ----------

const luxText = (lux) => `${lux >= 10 ? Math.round(lux).toLocaleString() : lux.toPrecision(2)} lux`;

// Starts updating the colors. onChange runs after each update (render.js redraws water
// and roads there; the dots pick the new color up on their own). Returns null when off.
export function startSky({ lat, lon, updateMs = 60000 }, params, clock, onChange) {
  if (params.get('sky') === '0') return null;

  const state = { date: clock.now(), altitude: 0, lux: 0 };
  const root = document.documentElement.style;
  function update() {
    state.date = clock.now();
    state.altitude = sunAltitude(state.date, lat, lon);
    const palette = paletteAt(state.altitude);
    state.lux = palette.lux;
    for (const [name, value] of Object.entries(palette)) if (name.startsWith('--')) root.setProperty(name, value);
    onChange?.();
  }
  update();
  if (clock.moving) setInterval(update, clock.lapseSec ? 100 : updateMs);

  return {
    describe: () => `Boston ${bostonClock(state.date)} · sun ${state.altitude.toFixed(1)}° · ${luxText(state.lux)}${clock.lapseSec ? ' · timelapse' : ''}`,
  };
}
