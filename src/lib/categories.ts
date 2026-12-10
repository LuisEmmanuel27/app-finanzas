export const SECTIONS = ['ingreso', 'gasto', 'deuda', 'ahorro'] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_LABELS: Record<Section, string> = {
  ingreso: 'Ingresos',
  gasto: 'Gastos',
  deuda: 'Deudas',
  ahorro: 'Ahorros',
};

/** Las que se crean al abrir un espacio (plan 5.4). */
export const DEFAULT_CATEGORIES: { name: string; section: Section }[] = [
  { name: 'Ingresos', section: 'ingreso' },
  { name: 'Gastos fijos', section: 'gasto' },
  { name: 'Hogar', section: 'gasto' },
  { name: 'Comida', section: 'gasto' },
  { name: 'Transporte', section: 'gasto' },
  { name: 'Ocio', section: 'gasto' },
  { name: 'Emergencias', section: 'gasto' },
  { name: 'Deudas', section: 'deuda' },
  { name: 'Ahorros', section: 'ahorro' },
];