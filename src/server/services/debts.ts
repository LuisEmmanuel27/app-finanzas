import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { todayISO } from '@/lib/dates';
import { estimatePayoff } from '@/lib/debts';
import { formatCents } from '@/lib/money';
import { db } from '@/server/db/client';
import { budgetLine, budgetLineAmount, debt, movement } from '@/server/db/schema';
import { RuleError } from '@/server/errors';
import { ForbiddenError, requireMember } from '@/server/permissions';
import { findCashMethodId } from './payment-methods';

/** Lo pagado a cada deuda del espacio: { budgetLineId: centavos }. */
async function getPaid(spaceId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({
      budgetLineId: movement.budgetLineId,
      total: sql<number>`sum(${movement.amountCents})`,
    })
    .from(movement)
    .where(and(eq(movement.spaceId, spaceId), eq(movement.type, 'pago_deuda')))
    .groupBy(movement.budgetLineId);

  return new Map(rows.map((r) => [r.budgetLineId, Number(r.total)]));
}

/** Las deudas del espacio con total, pagado, restante y cuándo acabarías. */
export async function listDebts(userId: string, spaceId: string) {
  await requireMember(userId, spaceId);

  const [lines, amounts, paid] = await Promise.all([
    db
      .select({
        id: budgetLine.id,
        name: budgetLine.name,
        status: budgetLine.status,
        schedule: budgetLine.schedule,
        creditor: debt.creditor,
        totalCents: debt.totalCents,
      })
      .from(budgetLine)
      .leftJoin(debt, eq(debt.budgetLineId, budgetLine.id))
      // Los pagos de tarjeta son partidas de sistema: van en su propia sección
      .where(and(eq(budgetLine.spaceId, spaceId), eq(budgetLine.kind, 'deuda'), isNull(budgetLine.systemKey)))
      .orderBy(asc(budgetLine.name)),
    db
      .select({
        budgetLineId: budgetLineAmount.budgetLineId,
        amountCents: budgetLineAmount.amountCents,
        effectiveFrom: budgetLineAmount.effectiveFrom,
      })
      .from(budgetLineAmount)
      .innerJoin(budgetLine, eq(budgetLine.id, budgetLineAmount.budgetLineId))
      // Los pagos de tarjeta son partidas de sistema: van en su propia sección
      .where(and(eq(budgetLine.spaceId, spaceId), eq(budgetLine.kind, 'deuda'), isNull(budgetLine.systemKey))),
    getPaid(spaceId),
  ]);

  const today = todayISO();
  return lines.map((line) => {
    const lineAmounts = amounts.filter((a) => a.budgetLineId === line.id);
    const paidCents = paid.get(line.id) ?? 0;
    // Sin total todavía no sabemos cuánto falta
    const remainingCents = line.totalCents === null ? null : Math.max(0, line.totalCents - paidCents);
    return {
      ...line,
      amounts: lineAmounts,
      paidCents,
      remainingCents,
      payoff:
        remainingCents === null ? null : estimatePayoff(line.schedule, lineAmounts, remainingCents, today),
    };
  });
}

async function findDebt(spaceId: string, id: string) {
  const [line] = await db
    .select()
    .from(budgetLine)
    .where(and(eq(budgetLine.id, id), eq(budgetLine.spaceId, spaceId), eq(budgetLine.kind, 'deuda')))
    .limit(1);
  if (!line) throw new ForbiddenError('Deuda no encontrada');
  return line;
}

/** Total y acreedor de una deuda. */
export async function setDebtInfo(
  userId: string,
  spaceId: string,
  id: string,
  info: { totalCents: number; creditor: string | null },
) {
  await requireMember(userId, spaceId);
  const line = await findDebt(spaceId, id);

  await db
    .insert(debt)
    .values({ budgetLineId: line.id, ...info })
    .onConflictDoUpdate({ target: debt.budgetLineId, set: { ...info, updatedAt: new Date() } });
}

/** Un pago a la deuda, desde tu efectivo. No es un gasto nuevo: baja lo que debes. */
export async function createDebtPayment(
  userId: string,
  spaceId: string,
  id: string,
  input: { amountCents: number; date: string; notes: string | null },
) {
  await requireMember(userId, spaceId);
  const line = await findDebt(spaceId, id);

  const [info] = await db.select().from(debt).where(eq(debt.budgetLineId, line.id)).limit(1);
  if (info) {
    const remaining = info.totalCents - ((await getPaid(spaceId)).get(line.id) ?? 0);
    if (input.amountCents > remaining) {
      throw new RuleError(
        remaining > 0 ? `Solo debes ${formatCents(remaining)}.` : 'Esta deuda ya está liquidada.',
      );
    }
  }

  const cashId = await findCashMethodId(spaceId);

  await db.insert(movement).values({
    spaceId,
    date: input.date,
    budgetLineId: line.id,
    amountCents: input.amountCents,
    type: 'pago_deuda',
    paymentMethodId: cashId,
    description: 'Pago',
    notes: input.notes,
    createdBy: userId,
  });
}