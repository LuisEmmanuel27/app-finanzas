import { and, desc, eq, gte, lte, count, sum } from 'drizzle-orm';
import { db } from '@/server/db/client';
import { budgetLine, movement, paymentMethod } from '@/server/db/schema';
import { RuleError } from '@/server/errors';
import { ForbiddenError, requireMember } from '@/server/permissions';
import { formatCents } from '@/lib/money';
import { assertCreditAvailable } from './cards';

/** Movimientos de un rango de fechas, con el nombre del concepto y de la forma de pago. */
export async function listMovements(userId: string, spaceId: string, start: string, end: string) {
  await requireMember(userId, spaceId);

  return db
    .select({
      id: movement.id,
      date: movement.date,
      amountCents: movement.amountCents,
      type: movement.type,
      description: movement.description,
      notes: movement.notes,
      createdBy: movement.createdBy,
      lineName: budgetLine.name,
      paymentMethodName: paymentMethod.name,
    })
    .from(movement)
    .innerJoin(budgetLine, eq(budgetLine.id, movement.budgetLineId))
    .leftJoin(paymentMethod, eq(paymentMethod.id, movement.paymentMethodId))
    .where(and(eq(movement.spaceId, spaceId), gte(movement.date, start), lte(movement.date, end)))
    .orderBy(desc(movement.date), desc(movement.createdAt));
}

export interface CreateMovementInput {
  date: string;
  budgetLineId: string;
  paymentMethodId: string;
  amountCents: number;
  description: string | null;
  notes: string | null;
}

export async function createMovement(userId: string, spaceId: string, input: CreateMovementInput) {
  await requireMember(userId, spaceId);

  const [line] = await db
    .select()
    .from(budgetLine)
    .where(
      and(
        eq(budgetLine.id, input.budgetLineId),
        eq(budgetLine.spaceId, spaceId),
        eq(budgetLine.status, 'activa'),
      ),
    )
    .limit(1);
  if (!line) throw new ForbiddenError('Concepto no encontrado');
  if (line.kind !== 'ingreso' && line.kind !== 'gasto') {
    throw new RuleError('Por ahora solo se registran ingresos y gastos.');
  }

  const [method] = await db
    .select()
    .from(paymentMethod)
    .where(
      and(
        eq(paymentMethod.id, input.paymentMethodId),
        eq(paymentMethod.spaceId, spaceId),
        eq(paymentMethod.archived, false),
      ),
    )
    .limit(1);
  if (!method) throw new ForbiddenError('Forma de pago no encontrada');
  if (line.kind === 'ingreso' && method.type === 'tdc') {
    throw new RuleError('Un ingreso no puede entrar a una tarjeta de crédito.');
  }

  await assertCreditAvailable(spaceId, method, input.amountCents);

  await db.insert(movement).values({
    spaceId,
    date: input.date,
    budgetLineId: line.id,
    amountCents: input.amountCents,
    type: line.kind, // ingreso o gasto, según el concepto
    paymentMethodId: method.id,
    description: input.description,
    notes: input.notes,
    createdBy: userId,
  });
}

export async function deleteMovement(userId: string, spaceId: string, id: string) {
  const { role } = await requireMember(userId, spaceId);

  const [found] = await db
    .select({ createdBy: movement.createdBy })
    .from(movement)
    .where(and(eq(movement.id, id), eq(movement.spaceId, spaceId)))
    .limit(1);
  if (!found) throw new ForbiddenError('Movimiento no encontrado');

  // Cada quien borra lo suyo; el dueño del espacio, todo
  if (found.createdBy !== userId && role !== 'owner') {
    throw new ForbiddenError('No puedes borrar un movimiento de otra persona');
  }

  if (await hasRefunds(id)) {
    throw new RuleError('Primero borra los reembolsos de este gasto.');
  }

  await db.delete(movement).where(eq(movement.id, id));
}

export interface CreateRefundInput {
  date: string;
  amountCents: number;
  notes: string | null;
}

/**
 * Reembolso o devolución de un gasto: regresa dinero a la misma forma de pago.
 * Resta del real del concepto; si fue con TDC, no toca tu efectivo (baja la deuda de la tarjeta).
 */
export async function createRefund(
  userId: string,
  spaceId: string,
  movementId: string,
  input: CreateRefundInput,
) {
  await requireMember(userId, spaceId);

  const [original] = await db
    .select()
    .from(movement)
    .where(and(eq(movement.id, movementId), eq(movement.spaceId, spaceId)))
    .limit(1);
  if (!original) throw new ForbiddenError('Movimiento no encontrado');
  if (original.type !== 'gasto') throw new RuleError('Solo un gasto se puede reembolsar.');
  if (input.date < original.date) {
    throw new RuleError('El reembolso no puede ser anterior a la compra.');
  }

  // Lo que ya se reembolsó antes de este gasto
  const [{ refunded }] = await db
    .select({ refunded: sum(movement.amountCents).mapWith(Number) })
    .from(movement)
    .where(eq(movement.refundOfId, original.id));
  const pending = original.amountCents - (refunded ?? 0);
  if (input.amountCents > pending) {
    throw new RuleError(
      pending > 0
        ? `Solo quedan ${formatCents(pending)} por reembolsar.`
        : 'Este gasto ya se reembolsó completo.',
    );
  }

  await db.insert(movement).values({
    spaceId,
    date: input.date,
    budgetLineId: original.budgetLineId,
    amountCents: input.amountCents,
    type: 'reembolso',
    paymentMethodId: original.paymentMethodId,
    description: original.description ? `Reembolso: ${original.description}` : 'Reembolso',
    notes: input.notes,
    createdBy: userId,
    refundOfId: original.id,
  });
}

/** Un gasto con reembolsos no se puede borrar hasta borrar sus reembolsos. */
export async function hasRefunds(movementId: string): Promise<boolean> {
  const [{ total }] = await db
    .select({ total: count() })
    .from(movement)
    .where(eq(movement.refundOfId, movementId));
  return total > 0;
}