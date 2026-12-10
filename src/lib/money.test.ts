import { describe, expect, it } from 'vitest';
import { formatCents, parseMoneyToCents } from '@/lib/money';

describe('parseMoneyToCents', () => {
  it.each([
    ['1234', 123400],
    ['1,234.5', 123450],
    ['$1,234.50', 123450],
    [' 99.9 ', 9990],
    ['0.05', 5],
    ['10.', 1000],
  ])('"%s" -> %i', (input, expected) => {
    expect(parseMoneyToCents(input)).toBe(expected);
  });

  it.each(['', 'abc', '1.234', '-5', '1.2.3'])('rechaza "%s"', (input) => {
    expect(parseMoneyToCents(input)).toBeNull();
  });
});

describe('formatCents', () => {
  it('formatea en pesos mexicanos', () => {
    expect(formatCents(123450)).toBe('$1,234.50');
    expect(formatCents(0)).toBe('$0.00');
  });
});