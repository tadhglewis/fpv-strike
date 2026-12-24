// Transverse Mercator, zone 55 south, WGS84 / GRS80 (Krueger series, good to a millimetre)
const a = 6378137, f = 1 / 298.257222101, n = f / (2 - f), k0 = 0.9996, L0 = 147 * Math.PI / 180, A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64), e = Math.sqrt(f * (2 - f));
const al = [n / 2 - 2 / 3 * n * n + 5 / 16 * n ** 3, 13 / 48 * n * n - 3 / 5 * n ** 3, 61 / 240 * n ** 3], be = [n / 2 - 2 / 3 * n * n + 37 / 96 * n ** 3, n * n / 48 + n ** 3 / 15, 17 / 480 * n ** 3], de = [2 * n - 2 / 3 * n * n - 2 * n ** 3, 7 / 3 * n * n - 8 / 5 * n ** 3, 56 / 15 * n ** 3];
export function utm(lon, lat) { const p = lat * Math.PI / 180, l = lon * Math.PI / 180 - L0, t = Math.sinh(Math.atanh(Math.sin(p)) - e * Math.atanh(e * Math.sin(p))), x = Math.atan2(t, Math.cos(l)), y = Math.atanh(Math.sin(l) / Math.hypot(1, t)); let X = x, Y = y; al.forEach((c, i) => { const j = 2 * (i + 1); X += c * Math.sin(j * x) * Math.cosh(j * y); Y += c * Math.cos(j * x) * Math.sinh(j * y); }); return [500000 + k0 * A * Y, 1e7 + k0 * A * X]; }
export function geo(E, Nn) { const X = (Nn - 1e7) / (k0 * A), Y = (E - 500000) / (k0 * A); let x = X, y = Y; be.forEach((c, i) => { const j = 2 * (i + 1); x -= c * Math.sin(j * X) * Math.cosh(j * Y); y -= c * Math.cos(j * X) * Math.sinh(j * Y); }); const c = Math.asin(Math.sin(x) / Math.cosh(y)); let p = c; de.forEach((d, i) => { p += d * Math.sin(2 * (i + 1) * c); }); return [(L0 + Math.atan2(Math.sinh(y), Math.cos(x))) * 180 / Math.PI, p * 180 / Math.PI]; }
/** Middle of the map: open farmland near Euroa, or ORIGIN=easting,northing for another place. World x is east and z is south of it, in metres. */
export const FARM = [382960, 5927140], [E0, N0] = process.env.ORIGIN ? process.env.ORIGIN.split(',').map(Number) : FARM;
export const world = (lon, lat) => { const [e, n] = utm(lon, lat); return [e - E0, N0 - n]; };
export const lonlat = (x, z) => geo(E0 + x, N0 - z);
const R = 6378137;
/** Web Mercator metres of a world point */
export const merc = (x, z) => { const [lo, la] = lonlat(x, z); return [lo * Math.PI / 180 * R, Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) * R]; };
