import { describe, expect, it } from 'vitest';
import {
  buildBudgetTable,
  buildPeriodSummaries,
  type BudgetLineData,
  type BudgetMovement,
} from '@/lib/budget';
import { getPeriod, periodsFrom } from '@/lib/dates';
import { formatCentsCompact } from '@/lib/money';

const categories = [
  { id: 'cat-ingresos', name: 'Ingresos', section: 'ingreso' as const },
  { id: 'cat-hogar', name: 'Hogar', section: 'gasto' as const },
  { id: 'cat-viejos', name: 'Viejos', section: 'gasto' as const },
];

const lines: BudgetLineData[] = [
  {
    id: 'sueldo', name: 'Sueldo', categoryId: 'cat-ingresos', kind: 'ingreso', status: 'activa',
    schedule: { type: 'dias_del_mes', days: [15, 31] },
    amounts: [{ amountCents: 1_000_000, effectiveFrom: '2026-01-01' }],
  },
  {
    id: 'super', name: 'Súper', categoryId: 'cat-hogar', kind: 'gasto', status: 'activa',
    schedule: { type: 'dias_del_mes', days: [1, 16] },
    amounts: [{ amountCents: 300_000, effectiveFrom: '2026-01-01' }],
  },
  {
    id: 'gym', name: 'Gimnasio', categoryId: 'cat-viejos', kind: 'gasto', status: 'inactiva',
    schedule: { type: 'variable' }, amounts: [],
  },
];

const mov = (budgetLineId: string, date: string, amountCents: number, type = 'gasto', pm: BudgetMovement['paymentMethodType'] = 'efectivo'): BudgetMovement =>
  ({ budgetLineId, date, amountCents, type, paymentMethodType: pm });

describe('periodsFrom', () => {
  it('da periodos seguidos, cruzando de año', () => {
    const keys = periodsFrom(getPeriod('2026-12-20', 'quincenal'), 3, 'quincenal').map((p) => p.key);
    expect(keys).toEqual(['2026-12-Q2', '2027-01-Q1', '2027-01-Q2']);
  });
});

describe('buildPeriodSummaries', () => {
  it('el sobrante real de un periodo es el saldo anterior del siguiente', () => {
    const periods = periodsFrom(getPeriod('2026-12-01', 'quincenal'), 3, 'quincenal');
    const [q1, q2, q3] = buildPeriodSummaries({
      periods, categories, lines, carryOverCents: 50_000,
      movements: [
        mov('sueldo', '2026-12-15', 1_000_000, 'ingreso'),
        mov('super', '2026-12-02', 280_000),
        mov('super', '2026-12-05', 40_000, 'gasto', 'tdc'), // no sale del efectivo
        mov('super', '2026-12-17', 100_000),
      ],
    });
    expect(q1.carryOverCents).toBe(50_000);
    expect(q1.leftover.realCents).toBe(50_000 + 1_000_000 - 280_000);
    expect(q2.carryOverCents).toBe(q1.leftover.realCents);
    expect(q3.carryOverCents).toBe(q2.leftover.realCents);
    expect(q3.carryOverCents).toBe(770_000 - 100_000);
  });
});

describe('buildBudgetTable', () => {
  it('una fila por concepto, una celda por periodo', () => {
    const periods = periodsFrom(getPeriod('2026-12-01', 'quincenal'), 2, 'quincenal');
    const summaries = buildPeriodSummaries({
      periods, categories, lines, carryOverCents: 0,
      // El gimnasio está inactivo: solo aparece en Q2, donde tuvo un movimiento
      movements: [mov('gym', '2026-12-20', 50_000)],
    });
    const table = buildBudgetTable(categories, summaries);

    expect(table.incomeGroups.map((g) => g.name)).toEqual(['Ingresos']);
    expect(table.otherGroups.map((g) => g.name)).toEqual(['Hogar', 'Viejos']);

    const viejos = table.otherGroups[1];
    expect(viejos.rows[0].cells[0]).toBeNull();
    expect(viejos.rows[0].cells[1]?.realCents).toBe(50_000);
    expect(viejos.totals).toEqual([
      { budgetCents: 0, realCents: 0 },
      { budgetCents: 0, realCents: 50_000 },
    ]);

    const superRow = table.otherGroups[0].rows[0];
    expect(superRow.cells.map((c) => c?.budgetCents)).toEqual([300_000, 300_000]);
  });
});

describe('formatCentsCompact', () => {
  it('redondea a pesos', () => {
    expect(formatCentsCompact(1_421_850)).toBe('$14,219');
    expect(formatCentsCompact(0)).toBe('$0');
  });
});

describe('ajustes por periodo', () => {
  it('el ajuste reemplaza lo de la frecuencia solo en su periodo', () => {
    const gas: BudgetLineData = {
      id: 'gas', name: 'Gas', categoryId: 'cat-hogar', kind: 'gasto', status: 'activa',
      schedule: { type: 'variable' }, amounts: [],
      overrides: [{ periodKey: '2026-12-Q2', amountCents: 60_000 }],
    };
    const superConAjuste: BudgetLineData = { ...lines[1], overrides: [{ periodKey: '2026-12-Q1', amountCents: 0 }] };
    const periods = periodsFrom(getPeriod('2026-12-01', 'quincenal'), 2, 'quincenal');
    const [q1, q2] = buildPeriodSummaries({
      periods, categories, lines: [gas, superConAjuste], movements: [], carryOverCents: 0,
    });
    const row = (s: typeof q1, id: string) => s.groups.flatMap((g) => g.rows).find((r) => r.id === id)!;

    expect(row(q1, 'gas')).toMatchObject({ budgetCents: 0, scheduledCents: 0, overridden: false });
    expect(row(q2, 'gas')).toMatchObject({ budgetCents: 60_000, scheduledCents: 0, overridden: true });
    // Un ajuste a $0 también cuenta: "este periodo no hay súper"
    expect(row(q1, 'super')).toMatchObject({ budgetCents: 0, scheduledCents: 300_000, overridden: true });
    expect(row(q2, 'super')).toMatchObject({ budgetCents: 300_000, overridden: false });
  });
});

describe('alertas "cerca" y gasto por tarjeta', () => {
  it('avisa al 80% y suma lo de cada TDC', () => {
    const [q1] = buildPeriodSummaries({
      periods: [getPeriod('2026-12-01', 'quincenal')],
      categories,
      lines,
      carryOverCents: 1_000_000,
      movements: [
        { ...mov('super', '2026-12-02', 150_000, 'gasto', 'tdc'), paymentMethodName: 'Stori' },
        { ...mov('super', '2026-12-03', 50_000, 'gasto', 'tdc'), paymentMethodName: 'Nu' },
        { ...mov('super', '2026-12-04', 50_000, 'gasto', 'tdc'), paymentMethodName: 'Stori' },
      ],
    });
    // Súper: $2,500 de $3,000 = 83%
    expect(q1.alerts).toEqual([
      {
        kind: 'cerca',
        level: 'warning',
        lineId: 'super',
        message: 'Súper: llevas 83% ($2,500.00 de $3,000.00)',
      },
    ]);
    expect(q1.byCard).toEqual([
      { name: 'Stori', cents: 200_000 },
      { name: 'Nu', cents: 50_000 },
    ]);
  });
});

describe('ahorros en la tabla', () => {
  it('aportación ideal vs. aportado, y lo planeado sale del sobrante', () => {
    const japon: BudgetLineData = {
      id: 'japon', name: 'Japón', categoryId: 'cat-ahorros', kind: 'ahorro', status: 'activa',
      schedule: { type: 'dias_del_mes', days: [15] },
      amounts: [{ amountCents: 200_000, effectiveFrom: '2026-01-01' }],
    };
    const cats = [...categories, { id: 'cat-ahorros', name: 'Ahorros', section: 'ahorro' as const }];
    const [q1] = buildPeriodSummaries({
      periods: [getPeriod('2026-12-01', 'quincenal')],
      categories: cats,
      lines: [lines[0], japon],
      carryOverCents: 0,
      movements: [
        mov('sueldo', '2026-12-15', 1_000_000, 'ingreso'),
        mov('japon', '2026-12-15', 250_000, 'aporte_ahorro'),
        mov('japon', '2026-12-15', 50_000, 'retiro_ahorro'),
      ],
    });
    const row = q1.groups.find((g) => g.section === 'ahorro')!.rows[0];
    expect(row).toMatchObject({ budgetCents: 200_000, realCents: 200_000, status: 'cumplido' });
    expect(q1.saving).toEqual({ budgetCents: 200_000, realCents: 200_000 });
    // Sobrante planeado: 10,000 de sueldo - 2,000 para Japón
    expect(q1.leftover.budgetCents).toBe(800_000);
    // Real: +10,000 - 2,500 aportados + 500 retirados
    expect(q1.leftover.realCents).toBe(800_000);
    expect(q1.expense.realCents).toBe(0); // ahorrar no es gastar
  });
});

describe('deudas en la tabla', () => {
  it('pago programado vs. pagado, y lo planeado sale del sobrante', () => {
    const prestamo: BudgetLineData = {
      id: 'prestamo', name: 'Préstamo tío', categoryId: 'cat-deudas', kind: 'deuda', status: 'activa',
      schedule: { type: 'dias_del_mes', days: [1] },
      amounts: [{ amountCents: 100_000, effectiveFrom: '2026-01-01' }],
    };
    const cats = [...categories, { id: 'cat-deudas', name: 'Deudas', section: 'deuda' as const }];
    const [q1] = buildPeriodSummaries({
      periods: [getPeriod('2026-12-01', 'quincenal')],
      categories: cats,
      lines: [prestamo],
      carryOverCents: 500_000,
      movements: [mov('prestamo', '2026-12-02', 60_000, 'pago_deuda')],
    });
    expect(q1.groups[0].rows[0]).toMatchObject({ budgetCents: 100_000, realCents: 60_000, status: 'pendiente' });
    expect(q1.debt).toEqual({ budgetCents: 100_000, realCents: 60_000 });
    expect(q1.leftover).toEqual({ budgetCents: 400_000, realCents: 440_000 });
    expect(q1.expense.realCents).toBe(0); // pagar una deuda no es un gasto nuevo
  });
});