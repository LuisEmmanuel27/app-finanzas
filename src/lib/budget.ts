import { cashEffect, type PaymentMethodType } from './cash';
import type { Period } from './dates';
import { formatCents } from './money';
import { project, type AmountVersion, type Schedule } from './schedule';

// ---------- Entradas (lo que el servicio trae de la base) ----------

export interface BudgetCategory {
  id: string;
  name: string;
  section: 'ingreso' | 'gasto' | 'deuda' | 'ahorro';
}

export interface BudgetLineData {
  id: string;
  name: string;
  categoryId: string;
  kind: 'ingreso' | 'gasto' | 'deuda' | 'ahorro' | 'aportacion';
  status: 'activa' | 'inactiva';
  schedule: Schedule;
  amounts: AmountVersion[];
  overrides?: { periodKey: string; amountCents: number }[]; // ajustes de un solo periodo (2D)
}

export interface BudgetMovement {
  budgetLineId: string;
  date: string;
  type: string; // 'ingreso' | 'gasto' | 'reembolso' | ...
  amountCents: number;
  paymentMethodType: PaymentMethodType;
  paymentMethodName?: string | null; // para el gasto por tarjeta (2E)
}

// ---------- Salidas ----------

export type CellStatus = 'sin_presupuesto' | 'ok' | 'cerca' | 'excedido' | 'pendiente' | 'cumplido';

export interface LineRow {
  id: string;
  name: string;
  kind: BudgetLineData['kind'];
  inactive: boolean;
  scheduledCents: number; // lo que dice la frecuencia
  overridden: boolean; // true si este periodo tiene un ajuste a mano
  budgetCents: number; // el ajuste si lo hay, si no, lo de la frecuencia
  realCents: number;
  diffCents: number; // presupuesto - real
  status: CellStatus;
}

export interface CategoryGroup {
  id: string;
  name: string;
  section: BudgetCategory['section'];
  rows: LineRow[];
  budgetCents: number;
  realCents: number;
}

export interface BudgetAlert {
  kind: 'sobregiro' | 'negativo' | 'excedido' | 'cerca' | 'tarjeta';
  level: 'danger' | 'warning';
  message: string;
  lineId?: string; // si la alerta es de un concepto, para enlazar a su detalle
}

export interface PeriodSummary {
  period: Period;
  groups: CategoryGroup[];
  carryOverCents: number; // saldo anterior (efectivo que sobró antes de este periodo)
  income: { budgetCents: number; realCents: number };
  expense: { budgetCents: number; realCents: number; cashCents: number };
  saving: { budgetCents: number; realCents: number }; // aportación ideal vs. aportado (neto de retiros)
  debt: { budgetCents: number; realCents: number }; // pagos programados vs. pagado
  available: { budgetCents: number; realCents: number }; // saldo anterior + ingresos
  leftover: { budgetCents: number; realCents: number }; // lo que sobra
  alerts: BudgetAlert[];
  byCard: { name: string; cents: number }[]; // gasto con cada TDC en el periodo
}

// ---------- Reglas ----------

/** A partir de qué porcentaje del tope un gasto se marca "cerca" (80%). */
export const NEAR_LIMIT_PERCENT = 80;

export function lineStatus(kind: LineRow['kind'], budgetCents: number, realCents: number): CellStatus {
  if (budgetCents === 0) return 'sin_presupuesto';

  // Ingresos, ahorros y pagos de deuda: lo bueno es llegar (o pasarse)
  if (kind === 'ingreso' || kind === 'ahorro' || kind === 'deuda') {
    return realCents >= budgetCents ? 'cumplido' : 'pendiente';
  }

  if (realCents > budgetCents) return 'excedido';
  // Comparación con enteros: real/budget >= 80%  <=>  real*100 >= budget*80
  if (realCents * 100 >= budgetCents * NEAR_LIMIT_PERCENT) return 'cerca';
  return 'ok';
}

/** Cuánto suma un movimiento al "real" de su concepto. */
function realContribution(m: BudgetMovement): number {
  switch (m.type) {
    case 'ingreso':
    case 'gasto':
    case 'aporte_ahorro':
    case 'pago_deuda':
    case 'pago_tarjeta':
      return m.amountCents;
    case 'reembolso':
    case 'retiro_ahorro':
      return -m.amountCents;
    default:
      return 0;
  }
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

/**
 * Presupuesto vs. real de UN concepto en UN periodo.
 * `movements` puede traer de otros conceptos o periodos: aquí se filtran.
 */
export function buildLineRow(line: BudgetLineData, period: Period, movements: BudgetMovement[]): LineRow {
  const inactive = line.status === 'inactiva';
  const scheduledCents = inactive
    ? 0
    : sum(project(line.schedule, line.amounts, period.start, period.end).map((o) => o.amountCents));
  // Un ajuste del periodo gana sobre la frecuencia (un inactivo no presupuesta nada)
  const override = inactive ? undefined : line.overrides?.find((o) => o.periodKey === period.key);
  const budgetCents = override ? override.amountCents : scheduledCents;
  const realCents = sum(
    movements
      .filter((m) => m.budgetLineId === line.id && m.date >= period.start && m.date <= period.end)
      .map(realContribution),
  );

  return {
    id: line.id,
    name: line.name,
    kind: line.kind,
    inactive,
    scheduledCents,
    overridden: Boolean(override),
    budgetCents,
    realCents,
    diffCents: budgetCents - realCents,
    status: lineStatus(line.kind, budgetCents, realCents),
  };
}

// ---------- Cálculo de un periodo ----------

export function buildPeriodSummary(input: {
  period: Period;
  categories: BudgetCategory[]; // ya ordenadas como se deben mostrar
  lines: BudgetLineData[];
  movements: BudgetMovement[]; // pueden venir de varios periodos: aquí se filtran
  carryOverCents: number;
}): PeriodSummary {
  const { period, categories, lines, carryOverCents } = input;
  const movements = input.movements.filter((m) => m.date >= period.start && m.date <= period.end);

    // 1. Una fila por concepto: presupuesto (motor) vs. real (movimientos)
  const rows = new Map<string, LineRow & { categoryId: string }>();
  for (const line of lines) {
    if (line.kind === 'aportacion') continue; // la aportación al grupo llega en la Fase 4

    const row = buildLineRow(line, period, movements);
    // Un inactivo sin movimientos en el periodo no se muestra
    if (row.inactive && row.realCents === 0) continue;

    rows.set(line.id, { ...row, categoryId: line.categoryId });
  }

  // 2. Agrupar por categoría, respetando el orden recibido
  const groups: CategoryGroup[] = [];
  for (const category of categories) {
    const groupRows = [...rows.values()]
      .filter((r) => r.categoryId === category.id)
      .map(({ categoryId: _, ...row }) => row)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    if (groupRows.length === 0) continue;

    groups.push({
      id: category.id,
      name: category.name,
      section: category.section,
      rows: groupRows,
      budgetCents: sum(groupRows.map((r) => r.budgetCents)),
      realCents: sum(groupRows.map((r) => r.realCents)),
    });
  }

  // 3. Totales
  const allRows = groups.flatMap((g) => g.rows);
  const ofKind = (kind: LineRow['kind']) => allRows.filter((r) => r.kind === kind);

  const income = {
    budgetCents: sum(ofKind('ingreso').map((r) => r.budgetCents)),
    realCents: sum(ofKind('ingreso').map((r) => r.realCents)),
  };

  const expenseLineIds = new Set(ofKind('gasto').map((r) => r.id));
  const expense = {
    budgetCents: sum(ofKind('gasto').map((r) => r.budgetCents)),
    realCents: sum(ofKind('gasto').map((r) => r.realCents)),
    // Lo que de verdad salió de tu efectivo en gastos (sin TDC ni ahorros)
    cashCents: 0 - sum(
      movements
        .filter((m) => expenseLineIds.has(m.budgetLineId))
        .map((m) => cashEffect(m.type, m.paymentMethodType, m.amountCents)),
    ),
  };

  const saving = {
    budgetCents: sum(ofKind('ahorro').map((r) => r.budgetCents)),
    realCents: sum(ofKind('ahorro').map((r) => r.realCents)),
  };

  const debt = {
    budgetCents: sum(ofKind('deuda').map((r) => r.budgetCents)),
    realCents: sum(ofKind('deuda').map((r) => r.realCents)),
  };

  const available = {
    budgetCents: carryOverCents + income.budgetCents,
    realCents: carryOverCents + income.realCents,
  };

  const leftover = {
    // Lo planeado para ahorrar y para pagar deudas también sale de lo disponible
    budgetCents: available.budgetCents - expense.budgetCents - saving.budgetCents - debt.budgetCents,
    // Todo lo que movió tu efectivo en el periodo, con la regla única de cash.ts
    realCents: carryOverCents + sum(movements.map((m) => cashEffect(m.type, m.paymentMethodType, m.amountCents))),
  };

  // 4. Alertas (nunca bloquean nada, solo avisan). Primero las graves.
  const alerts: BudgetAlert[] = [];

  if (leftover.budgetCents < 0) {
    alerts.push({
      kind: 'sobregiro',
      level: 'danger',
      message: `Lo presupuestado supera lo disponible por ${formatCents(-leftover.budgetCents)}`,
    });
  }

  if (leftover.realCents < 0) {
    alerts.push({
      kind: 'negativo',
      level: 'danger',
      message: `Gastaste ${formatCents(-leftover.realCents)} más del efectivo que tenías`,
    });
  }

  for (const r of ofKind('gasto').filter((r) => r.status === 'excedido')) {
    alerts.push({
      kind: 'excedido',
      level: 'danger',
      lineId: r.id,
      message: `${r.name}: ${formatCents(r.realCents)} de ${formatCents(r.budgetCents)} presupuestados`,
    });
  }

  for (const r of ofKind('gasto').filter((r) => r.status === 'cerca')) {
    const percent = Math.floor((r.realCents * 100) / r.budgetCents);
    alerts.push({
      kind: 'cerca',
      level: 'warning',
      lineId: r.id,
      message: `${r.name}: llevas ${percent}% (${formatCents(r.realCents)} de ${formatCents(r.budgetCents)})`,
    });
  }

  // 5. Gasto por tarjeta de crédito (de mayor a menor)
  const cards = new Map<string, number>();
  for (const m of movements) {
    if (!expenseLineIds.has(m.budgetLineId) || m.paymentMethodType !== 'tdc') continue;
    const name = m.paymentMethodName ?? 'Tarjeta';
    cards.set(name, (cards.get(name) ?? 0) + realContribution(m));
  }
  const byCard = [...cards]
    .map(([name, cents]) => ({ name, cents }))
    .filter((c) => c.cents !== 0)
    .sort((a, b) => b.cents - a.cents);

  return { period, groups, carryOverCents, income, expense, available, leftover, alerts, byCard, saving, debt };
}

// ---------- Varios periodos: la tabla ----------

/**
 * Calcula periodos seguidos. El sobrante real de cada uno es el saldo anterior
 * del siguiente, así que solo hace falta el saldo anterior del primero.
 */
export function buildPeriodSummaries(input: {
  periods: Period[];
  categories: BudgetCategory[];
  lines: BudgetLineData[];
  movements: BudgetMovement[];
  carryOverCents: number;
}): PeriodSummary[] {
  let carryOverCents = input.carryOverCents;
  return input.periods.map((period) => {
    const summary = buildPeriodSummary({ ...input, period, carryOverCents });
    carryOverCents = summary.leftover.realCents;
    return summary;
  });
}

export interface TableRow {
  id: string;
  name: string;
  inactive: boolean;
  cells: (LineRow | null)[]; // una por periodo; null si ese periodo no la muestra
}

export interface TableGroup {
  id: string;
  name: string;
  section: BudgetCategory['section'];
  rows: TableRow[];
  totals: { budgetCents: number; realCents: number }[]; // una por periodo
}

export interface BudgetTable {
  summaries: PeriodSummary[];
  incomeGroups: TableGroup[]; // arriba, antes de "Total disponible"
  otherGroups: TableGroup[]; // gastos (y en la Fase 3, deudas y ahorros)
}

/** Junta los resúmenes de varios periodos en filas: un concepto, una fila. */
export function buildBudgetTable(categories: BudgetCategory[], summaries: PeriodSummary[]): BudgetTable {
  const groups: TableGroup[] = [];

  for (const category of categories) {
    const perPeriod = summaries.map((s) => s.groups.find((g) => g.id === category.id));
    if (perPeriod.every((g) => !g)) continue;

    const rows = new Map<string, TableRow>();
    perPeriod.forEach((group, i) => {
      for (const row of group?.rows ?? []) {
        const tableRow = rows.get(row.id) ?? {
          id: row.id,
          name: row.name,
          inactive: row.inactive,
          cells: summaries.map(() => null),
        };
        tableRow.cells[i] = row;
        rows.set(row.id, tableRow);
      }
    });

    groups.push({
      id: category.id,
      name: category.name,
      section: category.section,
      rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')),
      totals: perPeriod.map((g) => ({ budgetCents: g?.budgetCents ?? 0, realCents: g?.realCents ?? 0 })),
    });
  }

  return {
    summaries,
    incomeGroups: groups.filter((g) => g.section === 'ingreso'),
    otherGroups: groups.filter((g) => g.section !== 'ingreso'),
  };
}