import { describe, expect, it } from 'vitest';
import { normalizeBdPhone } from './phone';

describe('normalizeBdPhone', () => {
  it('accepts local, national and E.164 forms', () => {
    expect(normalizeBdPhone('01711000001')).toBe('+8801711000001');
    expect(normalizeBdPhone('+880 1711-000001')).toBe('+8801711000001');
    expect(normalizeBdPhone('8801711000001')).toBe('+8801711000001');
  });
  it('rejects non-mobile numbers', () => {
    expect(normalizeBdPhone('01211000001')).toBeNull();
    expect(normalizeBdPhone('12345')).toBeNull();
  });
});
