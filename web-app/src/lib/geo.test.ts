import { describe, expect, it } from 'vitest';
import { distanceBand, haversineKm, snapToGrid } from './geo';

const GULSHAN2 = { lat: 23.7925, lon: 90.4143 };

describe('haversine', () => {
  it('matches the plan fixtures (Gulshan 2 -> Savar ~16.7 km, Narayanganj ~20.7 km)', () => {
    expect(haversineKm(GULSHAN2, { lat: 23.8583, lon: 90.2667 })).toBeCloseTo(16.7, 0);
    expect(haversineKm(GULSHAN2, { lat: 23.6238, lon: 90.5 })).toBeCloseTo(20.7, 0);
  });
  it('is zero for the same point and uses lon first = x correctly (swapped args differ)', () => {
    expect(haversineKm(GULSHAN2, GULSHAN2)).toBe(0);
    expect(haversineKm({ lat: 23.7925, lon: 90.4143 }, { lat: 90.4143, lon: 23.7925 })).toBeGreaterThan(1000);
  });
});

describe('snapToGrid', () => {
  it('is deterministic and stays within ~0.5 km of the true point', () => {
    const p = { lat: 23.80123, lon: 90.40987 };
    const s1 = snapToGrid(p);
    expect(snapToGrid(p)).toEqual(s1);
    expect(haversineKm(p, s1)).toBeLessThan(0.5);
  });
  it('maps nearby points in one cell to the same blurred pin', () => {
    const c = snapToGrid({ lat: 23.8001, lon: 90.4001 });
    expect(snapToGrid({ lat: c.lat + 0.0007, lon: c.lon - 0.0007 })).toEqual(c);
  });
});

describe('distanceBand', () => {
  it('buckets', () => {
    expect(distanceBand(1.2)).toBe('0-2 km');
    expect(distanceBand(3.4)).toBe('2-5 km');
    expect(distanceBand(9.4)).toBe('5-10 km');
    expect(distanceBand(10.1)).toBe('10-20 km');
    expect(distanceBand(19)).toBe('10-20 km');
  });
});
