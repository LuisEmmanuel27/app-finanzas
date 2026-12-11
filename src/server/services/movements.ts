import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/server/db/client';
import { budgetLine, movement, paymentMethod } from '@/server/db/schema';
import { RuleError } from '@/server/errors';
import { ForbiddenError, requireMember } from '@/server/permissions';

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

  await db.delete(movement).where(eq(movement.id, id));
}