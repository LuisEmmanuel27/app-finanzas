import { and, asc, eq, gte, lt, lte, sql } from 'drizzle-orm';
import {
  buildBudgetTable,
  buildPeriodSummaries,
  type BudgetLineData,
  type BudgetMovement,
} from '@/lib/budget';
import type { Period } from '@/lib/dates';
import { db } from '@/server/db/client';
import { budgetLine, budgetLineAmount, category, movement, paymentMethod } from '@/server/db/schema';
import { requireMember } from '@/server/permissions';

/**
 * Saldo anterior: el efectivo que quedó de todo lo anterior a `before`.
 * Ingresos suman; gastos y reembolsos pagados con TDC no tocan el efectivo.
 */
async function getCarryOver(spaceId: string, before: string): Promise<number> {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(
        case
          when ${movement.type} = 'ingreso' then ${movement.amountCents}
          when ${paymentMethod.type} = 'tdc' then 0
          when ${movement.type} = 'gasto' then -${movement.amountCents}
          when ${movement.type} = 'reembolso' then ${movement.amountCents}
          else 0
        end
      ), 0)`,
    })
    .from(movement)
    .leftJoin(paymentMethod, eq(paymentMethod.id, movement.paymentMethodId))
    .where(and(eq(movement.spaceId, spaceId), lt(movement.date, before)));

  return Number(row?.total ?? 0);
}

/** Todo lo que necesita la tabla para un rango de periodos (uno o varios seguidos). */
async function loadBudgetData(spaceId: string, start: string, end: string) {
  const [categories, lines, amounts, movements] = await Promise.all([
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
      })
      .from(movement)
      .leftJoin(paymentMethod, eq(paymentMethod.id, movement.paymentMethodId))
      .where(and(eq(movement.spaceId, spaceId), gte(movement.date, start), lte(movement.date, end))),
  ]);

  const lineData: BudgetLineData[] = lines.map((l) => ({
    id: l.id,
    name: l.name,
    categoryId: l.categoryId,
    kind: l.kind,
    status: l.status,
    schedule: l.schedule,
    amounts: amounts.filter((a) => a.budgetLineId === l.id),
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