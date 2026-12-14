import { and, asc, eq, sql } from 'drizzle-orm';
import { savingEffect } from '@/lib/cash';
import { formatCents } from '@/lib/money';
import { db } from '@/server/db/client';
import { budgetLine, budgetLineAmount, movement, paymentMethod, savingGoal } from '@/server/db/schema';
import { RuleError } from '@/server/errors';
import { ForbiddenError, requireMember } from '@/server/permissions';

/** Saldo de cada ahorro del espacio: { budgetLineId: centavos }. */
async function getBalances(spaceId: string): Promise<Map<string, number>> {
  const groups = await db
    .select({
      budgetLineId: movement.budgetLineId,
      type: movement.type,
      total: sql<number>`sum(${movement.amountCents})`,
    })
    .from(movement)
    .innerJoin(budgetLine, eq(budgetLine.id, movement.budgetLineId))
    .where(and(eq(movement.spaceId, spaceId), eq(budgetLine.kind, 'ahorro')))
    .groupBy(movement.budgetLineId, movement.type);

  const balances = new Map<string, number>();
  for (const g of groups) {
    const current = balances.get(g.budgetLineId) ?? 0;
    balances.set(g.budgetLineId, current + savingEffect(g.type, Number(g.total)));
  }
  return balances;
}

/** Los planes de ahorro del espacio, con su meta y su saldo. */
export async function listSavings(userId: string, spaceId: string) {
  await requireMember(userId, spaceId);

  const [plans, amounts, balances] = await Promise.all([
    db
      .select({
        id: budgetLine.id,
        name: budgetLine.name,
        status: budgetLine.status,
        schedule: budgetLine.schedule,
        targetCents: savingGoal.targetCents,
        targetDate: savingGoal.targetDate,
      })
      .from(budgetLine)
      .leftJoin(savingGoal, eq(savingGoal.budgetLineId, budgetLine.id))
      .where(and(eq(budgetLine.spaceId, spaceId), eq(budgetLine.kind, 'ahorro')))
      .orderBy(asc(budgetLine.name)),
    db
      .select({
        budgetLineId: budgetLineAmount.budgetLineId,
        amountCents: budgetLineAmount.amountCents,
        effectiveFrom: budgetLineAmount.effectiveFrom,
      })
      .from(budgetLineAmount)
      .innerJoin(budgetLine, eq(budgetLine.id, budgetLineAmount.budgetLineId))
      .where(and(eq(budgetLine.spaceId, spaceId), eq(budgetLine.kind, 'ahorro'))),
    getBalances(spaceId),
  ]);

  return plans.map((p) => ({
    ...p,
    amounts: amounts.filter((a) => a.budgetLineId === p.id),
    balanceCents: balances.get(p.id) ?? 0,
  }));
}

async function findSaving(spaceId: string, id: string) {
  const [line] = await db
    .select()
    .from(budgetLine)
    .where(and(eq(budgetLine.id, id), eq(budgetLine.spaceId, spaceId), eq(budgetLine.kind, 'ahorro')))
    .limit(1);
  if (!line) throw new ForbiddenError('Ahorro no encontrado');
  return line;
}

/** Guarda la meta. Sin monto ni fecha, se borra. */
export async function setSavingGoal(
  userId: string,
  spaceId: string,
  id: string,
  goal: { targetCents: number | null; targetDate: string | null },
) {
  await requireMember(userId, spaceId);
  const line = await findSaving(spaceId, id);

  if (goal.targetCents === null && goal.targetDate === null) {
    await db.delete(savingGoal).where(eq(savingGoal.budgetLineId, line.id));
    return;
  }

  await db
    .insert(savingGoal)
    .values({ budgetLineId: line.id, ...goal })
    .onConflictDoUpdate({ target: savingGoal.budgetLineId, set: { ...goal, updatedAt: new Date() } });
}

export interface SavingMovementInput {
  kind: 'aporte' | 'retiro';
  amountCents: number;
  date: string;
  notes: string | null;
}

/**
 * Aportar (de tu efectivo al ahorro) o retirar (del ahorro a tu efectivo).
 * Es una transferencia: no es ingreso ni gasto.
 */
export async function createSavingMovement(
  userId: string,
  spaceId: string,
  id: string,
  input: SavingMovementInput,
) {
  await requireMember(userId, spaceId);
  const line = await findSaving(spaceId, id);

  if (input.kind === 'aporte' && line.status === 'inactiva') {
    throw new RuleError('Reactiva el ahorro para aportarle.');
  }
  if (input.kind === 'retiro') {
    const balance = (await getBalances(spaceId)).get(line.id) ?? 0;
    if (input.amountCents > balance) {
      throw new RuleError(`Solo tienes ${formatCents(balance)} en este ahorro.`);
    }
  }

  // El otro lado de la transferencia es tu efectivo
  const [cash] = await db
    .select({ id: paymentMethod.id })
    .from(paymentMethod)
    .where(
      and(
        eq(paymentMethod.spaceId, spaceId),
        eq(paymentMethod.type, 'efectivo'),
        eq(paymentMethod.archived, false),
      ),
    )
    .orderBy(asc(paymentMethod.createdAt))
    .limit(1);
  if (!cash) throw new RuleError('Necesitas una forma de pago de efectivo.');

  await db.insert(movement).values({
    spaceId,
    date: input.date,
    budgetLineId: line.id,
    amountCents: input.amountCents,
    type: input.kind === 'aporte' ? 'aporte_ahorro' : 'retiro_ahorro',
    paymentMethodId: cash.id,
    description: input.kind === 'aporte' ? 'Aporte' : 'Retiro',
    notes: input.notes,
    createdBy: userId,
  });
}