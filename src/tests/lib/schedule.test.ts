import { describe, expect, it } from 'vitest';
import { amountAt, occurrences, project, scheduleSchema, type Schedule } from '@/lib/schedule';
import { getPeriod } from '@/lib/dates';

describe('occurrences: dias_del_mes', () => {
  const quincenal: Schedule = { type: 'dias_del_mes', days: [15, 'fin'] };

  it('cae el 15 y el último día', () => {
    expect(occurrences(quincenal, '2026-12-01', '2026-12-31')).toEqual(['2026-12-15', '2026-12-31']);
  });

  it('respeta el rango de un periodo (quincena 1)', () => {
    const q1 = getPeriod('2026-12-03', 'quincenal');
    expect(occurrences(quincenal, q1.start, q1.end)).toEqual(['2026-12-15']);
  });

  it('el 31 en febrero se mueve al último día', () => {
    const s: Schedule = { type: 'dias_del_mes', days: [31] };
    expect(occurrences(s, '2026-02-01', '2026-02-28')).toEqual(['2026-02-28']);
    expect(occurrences(s, '2028-02-01', '2028-02-29')).toEqual(['2028-02-29']);
  });

  it('no repite si dos días caen en la misma fecha', () => {
    const s: Schedule = { type: 'dias_del_mes', days: [30, 'fin'] };
    expect(occurrences(s, '2026-02-01', '2026-02-28')).toEqual(['2026-02-28']);
  });

  it('cruza de año', () => {
    const s: Schedule = { type: 'dias_del_mes', days: [1] };
    expect(occurrences(s, '2026-12-01', '2027-01-31')).toEqual(['2026-12-01', '2027-01-01']);
  });
});

describe('occurrences: cada_n_meses', () => {
  it('bimestral en meses pares', () => {
    const s: Schedule = { type: 'cada_n_meses', every: 2, fromMonth: 2, day: 10 };
    expect(occurrences(s, '2026-01-01', '2026-06-30')).toEqual(['2026-02-10', '2026-04-10', '2026-06-10']);
  });

  it('bimestral en meses impares', () => {
    const s: Schedule = { type: 'cada_n_meses', every: 2, fromMonth: 1, day: 'fin' };
    expect(occurrences(s, '2026-01-01', '2026-05-31')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
  });

  it('anual', () => {
    const s: Schedule = { type: 'cada_n_meses', every: 12, fromMonth: 11, day: 20 };
    expect(occurrences(s, '2026-01-01', '2027-12-31')).toEqual(['2026-11-20', '2027-11-20']);
  });
});

describe('occurrences: semanal y variable', () => {
  it('cada viernes', () => {
    // 2026-12-04 fue viernes
    const s: Schedule = { type: 'semanal', weekday: 5 };
    expect(occurrences(s, '2026-12-01', '2026-12-15')).toEqual(['2026-12-04', '2026-12-11']);
  });

  it('variable no se proyecta', () => {
    expect(occurrences({ type: 'variable' }, '2026-01-01', '2026-12-31')).toEqual([]);
  });
});

describe('montos con vigencia', () => {
  const versions = [
    { amountCents: 1_400_000, effectiveFrom: '2026-01-01' },
    { amountCents: 1_500_000, effectiveFrom: '2026-03-01' },
  ];

  it('usa la versión vigente en cada fecha', () => {
    expect(amountAt(versions, '2026-02-15')).toBe(1_400_000);
    expect(amountAt(versions, '2026-03-01')).toBe(1_500_000);
    expect(amountAt(versions, '2025-12-31')).toBe(0);
  });

  it('project combina fechas y montos', () => {
    const s: Schedule = { type: 'dias_del_mes', days: [15, 'fin'] };
    expect(project(s, versions, '2026-02-01', '2026-03-15')).toEqual([
      { date: '2026-02-15', amountCents: 1_400_000 },
      { date: '2026-02-28', amountCents: 1_400_000 },
      { date: '2026-03-15', amountCents: 1_500_000 },
    ]);
  });
});

describe('scheduleSchema', () => {
  it('acepta JSON válido y rechaza inválido', () => {
    expect(scheduleSchema.safeParse({ type: 'dias_del_mes', days: [15, 'fin'] }).success).toBe(true);
    expect(scheduleSchema.safeParse({ type: 'dias_del_mes', days: [] }).success).toBe(false);
    expect(scheduleSchema.safeParse({ type: 'dias_del_mes', days: [32] }).success).toBe(false);
    expect(scheduleSchema.safeParse({ type: 'semanal', weekday: 7 }).success).toBe(false);
    expect(scheduleSchema.safeParse({ type: 'otro' }).success).toBe(false);
  });
});