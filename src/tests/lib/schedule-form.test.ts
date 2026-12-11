import { describe, expect, it } from 'vitest';
import { describeSchedule, scheduleFromForm } from '@/lib/schedule-form';
import { occurrences, type Schedule } from '../../lib/schedule';

describe('scheduleFromForm', () => {
  it('convierte cada frecuencia', () => {
    expect(scheduleFromForm({ frequency: 'quincenal' })).toEqual({
      ok: true,
      schedule: { type: 'dias_del_mes', days: [15, 'fin'] },
    });
    expect(scheduleFromForm({ frequency: 'mensual', day: 'fin' })).toEqual({
      ok: true,
      schedule: { type: 'dias_del_mes', days: ['fin'] },
    });
    expect(scheduleFromForm({ frequency: 'varios_dias', days: '5, 20 ,FIN' })).toEqual({
      ok: true,
      schedule: { type: 'dias_del_mes', days: [5, 20, 'fin'] },
    });
    expect(scheduleFromForm({ frequency: 'bimestral', parity: 'pares', day: '10' })).toEqual({
      ok: true,
      schedule: { type: 'cada_n_meses', every: 2, fromMonth: 2, day: 10 },
    });
    expect(scheduleFromForm({ frequency: 'anual', month: 11, day: '20' })).toEqual({
      ok: true,
      schedule: { type: 'cada_n_meses', every: 12, fromMonth: 11, day: 20 },
    });
    expect(scheduleFromForm({ frequency: 'semanal', weekday: 0 })).toEqual({
      ok: true,
      schedule: { type: 'semanal', weekday: 0 },
    });
  });

  it('ignora campos que no aplican', () => {
    // El select de día siempre manda algo aunque esté oculto
    expect(scheduleFromForm({ frequency: 'quincenal', day: '3', parity: 'pares' })).toEqual({
      ok: true,
      schedule: { type: 'dias_del_mes', days: [15, 'fin'] },
    });
  });

  it.each([
    [{ frequency: 'mensual' as const }, 'day'],
    [{ frequency: 'varios_dias' as const, days: '5, 40' }, 'days'],
    [{ frequency: 'varios_dias' as const, days: '' }, 'days'],
    [{ frequency: 'bimestral' as const, day: '10' }, 'parity'],
    [{ frequency: 'anual' as const, day: '10' }, 'month'],
    [{ frequency: 'semanal' as const }, 'weekday'],
  ])('marca el campo con error (%j)', (fields, field) => {
    const result = scheduleFromForm(fields);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe(field);
  });
});

describe('anual: días que no existen en el mes', () => {
  it('rechaza 30 y 31 de febrero y 31 de abril', () => {
    expect(scheduleFromForm({ frequency: 'anual', month: 2, day: '30' })).toMatchObject({ ok: false, field: 'day' });
    expect(scheduleFromForm({ frequency: 'anual', month: 2, day: '31' })).toMatchObject({ ok: false, field: 'day' });
    expect(scheduleFromForm({ frequency: 'anual', month: 4, day: '31' })).toMatchObject({ ok: false, field: 'day' });
  });

  it('acepta 29 de febrero (cae el 28 en años no bisiestos) y fin de mes', () => {
    expect(scheduleFromForm({ frequency: 'anual', month: 2, day: '29' }).ok).toBe(true);
    expect(scheduleFromForm({ frequency: 'anual', month: 2, day: 'fin' }).ok).toBe(true);
  });
});

describe('describeSchedule', () => {
  it.each([
    [{ type: 'dias_del_mes', days: [15, 'fin'] }, 'Quincenal (15 y fin de mes)'],
    [{ type: 'dias_del_mes', days: [10] }, 'Mensual, día 10'],
    [{ type: 'dias_del_mes', days: ['fin'] }, 'Mensual, fin de mes'],
    [{ type: 'dias_del_mes', days: [5, 20, 'fin'] }, 'Días 5, 20 y fin de mes'],
    [{ type: 'cada_n_meses', every: 2, fromMonth: 2, day: 10 }, 'Bimestral (meses pares), día 10'],
    [{ type: 'cada_n_meses', every: 12, fromMonth: 11, day: 20 }, 'Anual, 20 de noviembre'],
    [{ type: 'semanal', weekday: 5 }, 'Cada viernes'],
    [{ type: 'variable' }, 'Variable'],
  ] as const)('%j -> %s', (schedule, text) => {
    expect(describeSchedule(schedule as never)).toBe(text);
  });
});

describe('anual el 29 de febrero', () => {
  it('cae el 29 en bisiesto y el 28 en año normal', () => {
    const s: Schedule = { type: 'cada_n_meses', every: 12, fromMonth: 2, day: 29 };
    expect(occurrences(s, '2027-01-01', '2028-12-31')).toEqual(['2027-02-28', '2028-02-29']);
  });
});