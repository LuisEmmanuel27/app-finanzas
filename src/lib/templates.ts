import type { Section } from './categories';
import type { ScheduleFormFields } from './schedule-form';

export interface Template {
  key: string;
  name: string;
  category: string; // nombre de la categoría sugerida
  section: Extract<Section, 'ingreso' | 'gasto'>;
  form: ScheduleFormFields;
}

/** Conceptos comunes para empezar rápido (plan 5.4). */
export const TEMPLATES: Template[] = [
  { key: 'sueldo', name: 'Sueldo', category: 'Ingresos', section: 'ingreso', form: { frequency: 'quincenal' } },
  { key: 'renta', name: 'Renta', category: 'Gastos fijos', section: 'gasto', form: { frequency: 'mensual', day: '1' } },
  { key: 'luz', name: 'Luz', category: 'Gastos fijos', section: 'gasto', form: { frequency: 'bimestral', parity: 'pares', day: '15' } },
  { key: 'agua', name: 'Agua', category: 'Gastos fijos', section: 'gasto', form: { frequency: 'mensual', day: '15' } },
  { key: 'internet', name: 'Internet', category: 'Gastos fijos', section: 'gasto', form: { frequency: 'mensual', day: '10' } },
  { key: 'celular', name: 'Celular', category: 'Gastos fijos', section: 'gasto', form: { frequency: 'mensual', day: '10' } },
  { key: 'gas', name: 'Gas', category: 'Hogar', section: 'gasto', form: { frequency: 'variable' } },
  { key: 'super', name: 'Súper', category: 'Comida', section: 'gasto', form: { frequency: 'quincenal' } },
  { key: 'gasolina', name: 'Gasolina', category: 'Transporte', section: 'gasto', form: { frequency: 'quincenal' } },
  { key: 'streaming', name: 'Streaming', category: 'Ocio', section: 'gasto', form: { frequency: 'mensual', day: '1' } },
];