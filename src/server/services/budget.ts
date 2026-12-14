import { and, asc, desc, eq, gte, lt, lte, sql } from 'drizzle-orm';
import {
  buildBudgetTable,
  buildLineRow,
  buildPeriodSummaries,
  type BudgetLineData,
  type BudgetMovement,
} from '@/lib/budget';
import { periodFromKey, type Period } from '@/lib/dates';
import { db } from '@/server/db/client';
import {
  budgetLine,
  budgetLineAmount,
  category,
  movement,
  paymentMethod,
  periodOverride,
  space,
} from '@/server/db/schema';
import { RuleError } from '@/server/errors';
import { ForbiddenError, requireMember } from '@/server/permissions';
import { cashEffect } from '@/lib/cash';

/**
 * Saldo anterior: el efectivo que quedó de todo lo anterior a `before`.
 * SQLite agrupa por tipo de movimiento y de forma de pago (unas cuantas filas,
 * aunque tengas años de datos) y la regla de cada grupo la pone cashEffect.
 */
async function getCarryOver(spaceId: string, before: string): Promise<number> {
  const groups = await db
    .select({
      type: movement.type,
      paymentMethodType: paymentMethod.type,
      total: sql<number>`sum(${movement.amountCents})`,
    })
    .from(movement)
    .leftJoin(paymentMethod, eq(paymentMethod.id, movement.paymentMethodId))
    .where(and(eq(movement.spaceId, spaceId), lt(movement.date, before)))
    .groupBy(movement.type, paymentMethod.type);

  return groups.reduce(
    (total, g) => total + cashEffect(g.type, g.paymentMethodType, Number(g.total)),
    0,
  );
}

/** Todo lo que necesita la tabla para un rango de periodos (uno o varios seguidos). */
async function loadBudgetData(spaceId: string, start: string, end: string) {
  const [categories, lines, amounts, movements, overrides] = await Promise.all([
    // Incluye archivadas: un concepto inactivo puede seguir en una categoría archivada
    db
      .select({ id: category.id, name: category.name, section: category.section })
      .from(category)
      .where(eq(category.spaceId, spaceId))
      .orderBy(asc(category.sort), asc(category.name)),
    db.select().from(budgetLine).where(eq(budgetLine.spaceId, spaceId)),
    db
      .select({
        budgetLineId: budgetLineAmount.budgetLineId,
        amountCents: budgetLineAmount.amountCents,
        effectiveFrom: budgetLineAmount.effectiveFrom,
      })
      .from(budgetLineAmount)
      .innerJoin(budgetLine, eq(budgetLine.id, budgetLineAmount.budgetLineId))
      .where(eq(budgetLine.spaceId, spaceId)),
    db
      .select({
        budgetLineId: movement.budgetLineId,
        date: movement.date,
        type: movement.type,
        amountCents: movement.amountCents,
        paymentMethodType: paymentMethod.type,
        paymentMethodName: paymentMethod.name,
      })
      .from(movement)
      .leftJoin(paymentMethod, eq(paymentMethod.id, movement.paymentMethodId))
      .where(and(eq(movement.spaceId, spaceId), gte(movement.date, start), lte(movement.date, end))),
    db
      .select({
        budgetLineId: periodOverride.budgetLineId,
        periodKey: periodOverride.periodKey,
        amountCents: periodOverride.amountCents,
      })
      .from(periodOverride)
      .innerJoin(budgetLine, eq(budgetLine.id, periodOverride.budgetLineId))
      .where(eq(budgetLine.spaceId, spaceId)),
  ]);

  const lineData: BudgetLineData[] = lines.map((l) => ({
    id: l.id,
    name: l.name,
    categoryId: l.categoryId,
    kind: l.kind,
    status: l.status,
    schedule: l.schedule,
    amounts: amounts.filter((a) => a.budgetLineId === l.id),
    overrides: overrides.filter((o) => o.budgetLineId === l.id),
  }));

  return { categories, lines: lineData, movements: movements satisfies BudgetMovement[] };
}

/**
 * La tabla de varios periodos seguidos (o uno solo, para el celular).
 * Una sola ida a la base para todo el rango.
 */
export async function getBudgetTable(userId: string, spaceId: string, periods: Period[]) {
  await requireMember(userId, spaceId);

  const first = periods[0];
  const last = periods[periods.length - 1];
  const [data, carryOverCents] = await Promise.all([
    loadBudgetData(spaceId, first.start, last.end),
    getCarryOver(spaceId, first.start),
  ]);

  const summaries = buildPeriodSummaries({ periods, carryOverCents, ...data });
  return buildBudgetTable(data.categories, summaries);
}

// ---------- Detalle de una celda y ajustes por periodo (2D) ----------

/** La partida (ingreso o gasto) de este espacio, o ForbiddenError. */
async function findLine(spaceId: string, budgetLineId: string) {
  const [line] = await db
    .select()
    .from(budgetLine)
    .where(and(eq(budgetLine.id, budgetLineId), eq(budgetLine.spaceId, spaceId)))
    .limit(1);
  if (!line || (line.kind !== 'ingreso' && line.kind !== 'gasto' && line.kind !== 'ahorro')) {
    throw new ForbiddenError('Concepto no encontrado');
  }
  return line;
}

/** Un concepto en un periodo: presupuesto (con o sin ajuste), real y sus movimientos. */
export async function getCellDetail(userId: string, spaceId: string, budgetLineId: string, period: Period) {
  await requireMember(userId, spaceId);
  const line = await findLine(spaceId, budgetLineId);

  const [amounts, overrides, movements] = await Promise.all([
    db
      .select({ amountCents: budgetLineAmount.amountCents, effectiveFrom: budgetLineAmount.effectiveFrom })
      .from(budgetLineAmount)
      .where(eq(budgetLineAmount.budgetLineId, line.id)),
    db
      .select({ periodKey: periodOverride.periodKey, amountCents: periodOverride.amountCents })
      .from(periodOverride)
      .where(and(eq(periodOverride.budgetLineId, line.id), eq(periodOverride.periodKey, period.key))),
    db
      .select({
        id: movement.id,
        budgetLineId: movement.budgetLineId,
        date: movement.date,
        type: movement.type,
        amountCents: movement.amountCents,
        description: movement.description,
        paymentMethodName: paymentMethod.name,
        paymentMethodType: paymentMethod.type,
      })
      .from(movement)
      .leftJoin(paymentMethod, eq(paymentMethod.id, movement.paymentMethodId))
      .where(
        and(
          eq(movement.budgetLineId, line.id),
          gte(movement.date, period.start),
          lte(movement.date, period.end),
        ),
      )
      .orderBy(desc(movement.date), desc(movement.createdAt)),
  ]);

  const row = buildLineRow({ ...line, amounts, overrides }, period, movements);
  return { line, row, movements };
}

/** Valida que la clave sea de un periodo del tipo que usa el espacio. */
async function requirePeriodKey(spaceId: string, periodKey: string) {
  const [found] = await db
    .select({ periodType: space.periodType })
    .from(space)
    .where(eq(space.id, spaceId))
    .limit(1);
  if (!found || !periodFromKey(periodKey, found.periodType)) {
    throw new RuleError('Periodo no válido.');
  }
}

/** Presupuesto a mano para un solo periodo. Si ya había ajuste, se reemplaza. */
export async function setPeriodOverride(
  userId: string,
  spaceId: string,
  budgetLineId: string,
  periodKey: string,
  amountCents: number,
) {
  await requireMember(userId, spaceId);
  const line = await findLine(spaceId, budgetLineId);
  if (line.status === 'inactiva') throw new RuleError('Reactiva el concepto para ajustarlo.');
  await requirePeriodKey(spaceId, periodKey);

  await db
    .insert(periodOverride)
    .values({ budgetLineId: line.id, periodKey, amountCents })
    .onConflictDoUpdate({
      target: [periodOverride.budgetLineId, periodOverride.periodKey],
      set: { amountCents, updatedAt: new Date() },
    });
}

/** Quita el ajuste: el periodo vuelve a lo que dice la frecuencia. */
export async function deletePeriodOverride(
  userId: string,
  spaceId: string,
  budgetLineId: string,
  periodKey: string,
) {
  await requireMember(userId, spaceId);
  const line = await findLine(spaceId, budgetLineId);

  await db
    .delete(periodOverride)
    .where(and(eq(periodOverride.budgetLineId, line.id), eq(periodOverride.periodKey, periodKey)));
}