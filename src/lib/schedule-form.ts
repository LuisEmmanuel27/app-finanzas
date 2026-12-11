import type { Schedule } from './schedule';
import { daysInMonth } from './dates';

// ---------- Opciones que ve el usuario ----------

export const FREQUENCIES = [
  'quincenal',
  'mensual',
  'varios_dias',
  'bimestral',
  'anual',
  'semanal',
  'variable',
] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  quincenal: 'Quincenal (15 y fin de mes)',
  mensual: 'Mensual',
  varios_dias: 'Varios días del mes',
  bimestral: 'Bimestral',
  anual: 'Anual',
  semanal: 'Semanal',
  variable: 'Variable (sin fecha fija)',
};

export const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

export const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// ---------- Formulario -> Schedule ----------

/** Lo que llega del formulario (todo opcional menos la frecuencia). */
export interface ScheduleFormFields {
  frequency: Frequency;
  day?: string | null; // '1'..'31' o 'fin'
  days?: string | null; // "5, 20, fin"
  parity?: 'pares' | 'impares' | null;
  month?: number | null; // 1..12
  weekday?: number | null; // 0..6
}

export type ScheduleFormResult =
  | { ok: true; schedule: Schedule }
  | { ok: false; field: keyof ScheduleFormFields; message: string };

type Day = number | 'fin';

function parseDay(value: string): Day | null {
  const text = value.trim().toLowerCase();
  if (text === 'fin') return 'fin';
  if (!/^\d{1,2}$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= 31 ? n : null;
}

const ok = (schedule: Schedule): ScheduleFormResult => ({ ok: true, schedule });
const fail = (field: keyof ScheduleFormFields, message: string): ScheduleFormResult => ({
  ok: false,
  field,
  message,
});

/** Convierte los campos del formulario en un Schedule válido, o dice qué campo está mal. */
export function scheduleFromForm(fields: ScheduleFormFields): ScheduleFormResult {
  const day = fields.day ? parseDay(fields.day) : null;

  switch (fields.frequency) {
    case 'quincenal':
      return ok({ type: 'dias_del_mes', days: [15, 'fin'] });

    case 'variable':
      return ok({ type: 'variable' });

    case 'mensual':
      if (day === null) return fail('day', 'Elige el día');
      return ok({ type: 'dias_del_mes', days: [day] });

    case 'varios_dias': {
      const parts = (fields.days ?? '').split(',').map((p) => p.trim()).filter(Boolean);
      const days = parts.map(parseDay);
      if (days.length === 0 || days.some((d) => d === null)) {
        return fail('days', 'Escribe días del 1 al 31 o "fin", separados por coma');
      }
      return ok({ type: 'dias_del_mes', days: days as Day[] });
    }

    case 'bimestral':
      if (!fields.parity) return fail('parity', 'Elige meses pares o impares');
      if (day === null) return fail('day', 'Elige el día');
      return ok({
        type: 'cada_n_meses',
        every: 2,
        fromMonth: fields.parity === 'pares' ? 2 : 1,
        day,
      });

    case 'anual': {
      const month = fields.month;
      if (!month || month < 1 || month > 12) return fail('month', 'Elige el mes');
      if (day === null) return fail('day', 'Elige el día');
      const maxDay = daysInMonth(2024, month);
      if (day !== 'fin' && day > maxDay) {
        return fail('day', `En ${MONTHS[month - 1]} hay máximo ${maxDay} días, usa "Fin de mes"`);
      }
      return ok({ type: 'cada_n_meses', every: 12, fromMonth: month, day });
    }

    case 'semanal': {
      const weekday = fields.weekday;
      if (weekday == null || weekday < 0 || weekday > 6) {
        return fail('weekday', 'Elige el día de la semana');
      }
      return ok({ type: 'semanal', weekday });
    }

    default: {
      // Si agregas una frecuencia y olvidas manejarla, TypeScript marca error aquí
      const unreachable: never = fields.frequency;
      return fail('frequency', `Frecuencia desconocida: ${unreachable}`);
    }
  }
}

// ---------- Schedule -> texto para mostrar ----------

const dayText = (d: Day) => (d === 'fin' ? 'fin de mes' : `día ${d}`);

function joinList(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`;
}

export function describeSchedule(schedule: Schedule): string {
  switch (schedule.type) {
    case 'variable':
      return 'Variable';

    case 'semanal':
      return `Cada ${WEEKDAYS[schedule.weekday]}`;

    case 'dias_del_mes': {
      const { days } = schedule;
      if (days.length === 2 && days[0] === 15 && days[1] === 'fin') {
        return 'Quincenal (15 y fin de mes)';
      }
      if (days.length === 1) return `Mensual, ${dayText(days[0])}`;
      return `Días ${joinList(days.map((d) => (d === 'fin' ? 'fin de mes' : String(d))))}`;
    }

    case 'cada_n_meses': {
      const { every, fromMonth, day } = schedule;
      const month = MONTHS[fromMonth - 1];
      if (every === 12) {
        return day === 'fin' ? `Anual, último día de ${month}` : `Anual, ${day} de ${month}`;
      }
      if (every === 2) {
        return `Bimestral (meses ${fromMonth % 2 === 0 ? 'pares' : 'impares'}), ${dayText(day)}`;
      }
      return `Cada ${every} meses desde ${month}, ${dayText(day)}`;
    }
  }
}