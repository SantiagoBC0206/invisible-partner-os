import { describe, expect, it } from 'vitest';
import {
  centsToInput, formatMoney, formatPctFromBps, initials, monthLabel,
  parseAmountToCents, toISODate
} from './format';

describe('parseAmountToCents', () => {
  it('parses Colombian notation', () => {
    expect(parseAmountToCents('1.234,56')).toBe(123456);
    expect(parseAmountToCents('$ 1.000')).toBe(100000);
    expect(parseAmountToCents('97,50')).toBe(9750);
  });

  it('parses US notation', () => {
    expect(parseAmountToCents('1,234.56')).toBe(123456);
    expect(parseAmountToCents('97.5')).toBe(9750);
    expect(parseAmountToCents('1,000')).toBe(100000);
  });

  it('handles integers, zero and negatives', () => {
    expect(parseAmountToCents('0')).toBe(0);
    expect(parseAmountToCents('')).toBe(0);
    expect(parseAmountToCents('-12,30')).toBe(-1230);
  });

  it('never loses cents through floating point', () => {
    expect(parseAmountToCents('0,29')).toBe(29);
    expect(parseAmountToCents('19,99')).toBe(1999);
    expect(parseAmountToCents('1234567,89')).toBe(123456789);
  });
});

describe('formatting', () => {
  it('formats money with locale separators', () => {
    const formatted = formatMoney(123456, 'USD');
    expect(formatted).toContain('1.234,56');
  });

  it('formats basis points as percentages', () => {
    expect(formatPctFromBps(4000)).toBe('40%');
    expect(formatPctFromBps(3333, 1)).toBe('33,3%');
  });

  it('converts cents to form input', () => {
    expect(centsToInput(9750)).toBe('97.50');
    expect(centsToInput(0)).toBe('0.00');
  });

  it('computes initials', () => {
    expect(initials('María Fernanda López')).toBe('MF');
    expect(initials(null)).toBe('?');
  });

  it('formats month labels', () => {
    expect(monthLabel('2026-01')).toMatch(/ene/i);
  });

  it('serialises dates in local ISO form', () => {
    expect(toISODate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
