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
}

export interface BudgetMovement {
  budgetLineId: string;
  date: string;
  type: string; // 'ingreso' | 'gasto' | 'reembolso' | ...
  amountCents: number;
  paymentMethodType: 'efectivo' | 'tdc' | 'ahorro' | null;
}

// ---------- Salidas ----------

export type CellStatus = 'sin_presupuesto' | 'ok' | 'cerca' | 'excedido' | 'pendiente' | 'cumplido';

export interface LineRow {
  id: string;
  name: string;
  kind: BudgetLineData['kind'];
  inactive: boolean;
  budgetCents: number;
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
  kind: 'excedido' | 'sobregiro';
  message: string;
}

export interface PeriodSummary {
  period: Period;
  groups: CategoryGroup[];
  carryOverCents: number; // saldo anterior (efectivo que sobró antes de este periodo)
  income: { budgetCents: number; realCents: number };
  expense: { budgetCents: number; realCents: number; cashCents: number };
  available: { budgetCents: number; realCents: number }; // saldo anterior + ingresos
  leftover: { budgetCents: number; realCents: number }; // lo que sobra
  alerts: BudgetAlert[];
}

// ---------- Reglas ----------

/** A partir de qué porcentaje del tope un gasto se marca "cerca" (80%). */
export const NEAR_LIMIT_PERCENT = 80;

export function lineStatus(kind: LineRow['kind'], budgetCents: number, realCents: number): CellStatus {
  if (budgetCents === 0) return 'sin_presupuesto';

  if (kind === 'ingreso') return realCents >= budgetCents ? 'cumplido' : 'pendiente';

  if (realCents > budgetCents) return 'excedido';
  // Comparación con enteros: real/budget >= 80%  <=>  real*100 >= budget*80
  if (realCents * 100 >= budgetCents * NEAR_LIMIT_PERCENT) return 'cerca';
  return 'ok';
}

/** Cuánto suma un movimiento al "real" de su concepto. */
function realContribution(m: BudgetMovement): number {
  if (m.type === 'ingreso' || m.type === 'gasto') return m.amountCents;
  if (m.type === 'reembolso') return -m.amountCents; // Fase 3
  return 0;
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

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
    if (line.kind !== 'ingreso' && line.kind !== 'gasto') continue; // deudas y ahorros: Fase 3

    const inactive = line.status === 'inactiva';
    const budgetCents = inactive
      ? 0
      : sum(project(line.schedule, line.amounts, period.start, period.end).map((o) => o.amountCents));
    const realCents = sum(movements.filter((m) => m.budgetLineId === line.id).map(realContribution));

    // Un inactivo sin movimientos en el periodo no se muestra
    if (inactive && realCents === 0) continue;

    rows.set(line.id, {
      id: line.id,
      name: line.name,
      kind: line.kind,
      categoryId: line.categoryId,
      inactive,
      budgetCents,
      realCents,
      diffCents: budgetCents - realCents,
      status: lineStatus(line.kind, budgetCents, realCents),
    });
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
    // Con TDC cuenta como gasto, pero no sale del efectivo (plan, decisión 1)
    cashCents: sum(
      movements
        .filter((m) => expenseLineIds.has(m.budgetLineId) && m.paymentMethodType !== 'tdc')
        .map(realContribution),
    ),
  };

  const available = {
    budgetCents: carryOverCents + income.budgetCents,
    realCents: carryOverCents + income.realCents,
  };

  const leftover = {
    budgetCents: available.budgetCents - expense.budgetCents,
    realCents: available.realCents - expense.cashCents,
  };

  // 4. Alertas (nunca bloquean nada, solo avisan)
  const alerts: BudgetAlert[] = ofKind('gasto')
    .filter((r) => r.status === 'excedido')
    .map((r) => ({
      kind: 'excedido' as const,
      message: `${r.name}: ${formatCents(r.realCents)} de ${formatCents(r.budgetCents)} presupuestados`,
    }));

  if (leftover.budgetCents < 0) {
    alerts.unshift({
      kind: 'sobregiro',
      message: `Lo presupuestado supera lo disponible por ${formatCents(-leftover.budgetCents)}`,
    });
  }

  return { period, groups, carryOverCents, income, expense, available, leftover, alerts };
}