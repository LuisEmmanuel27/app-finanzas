import { describe, expect, it } from 'vitest';
import { formatPeriod, getPeriod, periodFromKey, prevPeriod } from '@/lib/dates';

describe('prevPeriod', () => {
  it('retrocede de Q2 a Q1, de Q1 al mes anterior y de enero a diciembre', () => {
    const q2 = getPeriod('2026-03-20', 'quincenal');
    expect(prevPeriod(q2, 'quincenal').key).toBe('2026-03-Q1');
    expect(prevPeriod(prevPeriod(q2, 'quincenal'), 'quincenal')).toEqual({
      key: '2026-02-Q2', start: '2026-02-16', end: '2026-02-28',
    });
    expect(prevPeriod(getPeriod('2027-01-05', 'quincenal'), 'quincenal').key).toBe('2026-12-Q2');
    expect(prevPeriod(getPeriod('2027-01-05', 'mensual'), 'mensual').key).toBe('2026-12');
  });
});

describe('periodFromKey', () => {
  it('lee claves válidas', () => {
    expect(periodFromKey('2026-12-Q2', 'quincenal')?.start).toBe('2026-12-16');
    expect(periodFromKey('2026-02', 'mensual')?.end).toBe('2026-02-28');
  });

  it.each([
    ['', 'quincenal'], [null, 'quincenal'], ['2026-13-Q1', 'quincenal'],
    ['2026-12', 'quincenal'], ['2026-12-Q1', 'mensual'], ['2026-12-Q3', 'quincenal'], ['hola', 'mensual'],
  ] as const)('rechaza %s (%s)', (key, type) => {
    expect(periodFromKey(key, type)).toBeNull();
  });
});

describe('formatPeriod', () => {
  it('formatea quincenas y meses', () => {
    expect(formatPeriod(getPeriod('2026-12-03', 'quincenal'), 'quincenal')).toBe('1-15 diciembre de 2026');
    expect(formatPeriod(getPeriod('2026-02-20', 'quincenal'), 'quincenal')).toBe('16-28 febrero de 2026');
    expect(formatPeriod(getPeriod('2026-12-03', 'mensual'), 'mensual')).toBe('diciembre de 2026');
  });
});