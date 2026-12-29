import type { GeoPoint } from '../api/types';

const R = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle ("straight line") distance in km. Radius rules in the product use this, not driving distance. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Deterministic snap to a ~500 m grid (random jitter can be averaged away by refreshing, a snap cannot). */
export function snapToGrid(p: GeoPoint, cellKm = 0.5): GeoPoint {
  const latStep = cellKm / 111.32;
  const lat = (Math.floor(p.lat / latStep) + 0.5) * latStep;
  // Longitude step uses the snapped latitude so every point in a cell maps to the same pin.
  const lonStep = cellKm / (111.32 * Math.cos(rad(lat)));
  return { lat: +lat.toFixed(5), lon: +((Math.floor(p.lon / lonStep) + 0.5) * lonStep).toFixed(5) };
}

export const DISTANCE_BANDS = [2, 5, 10, 20] as const;

/** Band shown to workers before they accept. Bands: 0-2 km, 2-5 km, 5-10 km, 10-20 km. */
export function distanceBand(km: number): string {
  let lo = 0;
  for (const hi of DISTANCE_BANDS) {
    if (km <= hi) return `${lo}-${hi} km`;
    lo = hi;
  }
  return `${lo}+ km`;
}

export function formatKm(km: number): string {
  return km < 10 ? km.toFixed(1) : String(Math.round(km));
}

/** Google Maps deep link that opens the Maps app; free, no API key. */
export function navigateUrl(p: GeoPoint): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
}

export const DHAKA_CENTER: GeoPoint = { lat: 23.7925, lon: 90.4143 };

/**
 * Customer search radii: the `requests.radiusOptionsKm` setting (default 10, 15, 20), which the owner can change.
 * The list is updated in place at start-up from `api.catalog.radiusOptions()` (GET /config), before the first screen is drawn.
 */
export const RADIUS_OPTIONS_KM: number[] = [10, 15, 20];
export function setRadiusOptions(km: number[]) {
  const clean = [...new Set(km.filter((k) => Number.isFinite(k) && k > 0))].sort((a, b) => a - b);
  if (clean.length) RADIUS_OPTIONS_KM.splice(0, RADIUS_OPTIONS_KM.length, ...clean);
}
