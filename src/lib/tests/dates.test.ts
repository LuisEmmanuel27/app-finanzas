import { describe, expect, it } from 'vitest';
import { daysInMonth, getPeriod, nextPeriod, formatDate } from '@/lib/dates';

describe('daysInMonth', () => {
  it('maneja febrero normal y bisiesto', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 12)).toBe(31);
  });
});

describe('getPeriod', () => {
  it('quincena 1 y 2', () => {
    expect(getPeriod('2026-12-15', 'quincenal')).toEqual({
      key: '2026-12-Q1', start: '2026-12-01', end: '2026-12-15',
    });
    expect(getPeriod('2026-02-16', 'quincenal')).toEqual({
      key: '2026-02-Q2', start: '2026-02-16', end: '2026-02-28',
    });
  });

  it('mensual', () => {
    expect(getPeriod('2026-12-31', 'mensual').key).toBe('2026-12');
  });
});

describe('nextPeriod', () => {
  it('avanza de Q1 a Q2 y de diciembre a enero', () => {
    const q1 = getPeriod('2026-12-01', 'quincenal');
    const q2 = nextPeriod(q1, 'quincenal');
    expect(q2.key).toBe('2026-12-Q2');
    expect(nextPeriod(q2, 'quincenal').key).toBe('2027-01-Q1');
    expect(nextPeriod(getPeriod('2026-12-05', 'mensual'), 'mensual').key).toBe('2027-01');
  });
});

describe('formatDate', () => {
  it('formatea en español sin moverse de día', () => {
    expect(formatDate('2026-03-01')).toBe('1 mar 2026');
    expect(formatDate('2026-12-31')).toBe('31 dic 2026');
  })
})