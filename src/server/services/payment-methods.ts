import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/server/db/client';
import { paymentMethod } from '@/server/db/schema';
import { ForbiddenError, requireMember } from '@/server/permissions';
import { RuleError } from '../errors';

export interface PaymentMethodInput {
  name: string;
  type: 'efectivo' | 'tdc';
  cutDay?: number | null;
  dueDay?: number | null;
  creditLimit?: number | null; // centavos
  idealCap?: number | null; // centavos
}

export async function listPaymentMethods(userId: string, spaceId: string) {
  await requireMember(userId, spaceId);

  return db
    .select()
    .from(paymentMethod)
    .where(and(eq(paymentMethod.spaceId, spaceId), eq(paymentMethod.archived, false)))
    .orderBy(asc(paymentMethod.type), asc(paymentMethod.name));
}

export async function createPaymentMethod(
  userId: string,
  spaceId: string,
  input: PaymentMethodInput,
) {
  await requireMember(userId, spaceId);
  const isTdc = input.type === 'tdc';

  const [created] = await db
    .insert(paymentMethod)
    .values({
      spaceId,
      ownerUserId: userId,
      name: input.name,
      type: input.type,
      // Los datos de TDC solo se guardan si es TDC
      cutDay: isTdc ? (input.cutDay ?? null) : null,
      dueDay: isTdc ? (input.dueDay ?? null) : null,
      creditLimitCents: isTdc ? (input.creditLimit ?? null) : null,
      idealCapCents: input.idealCap ?? null,
    })
    .returning();

  return created;
}

/** Archivar en lugar de borrar: los movimientos viejos siguen apuntando a ella. */
export async function archivePaymentMethod(userId: string, spaceId: string, id: string) {
  const { role } = await requireMember(userId, spaceId);

  // Buscamos por id Y por espacio: un id de otro espacio no se encuentra
  const [found] = await db
    .select({ ownerUserId: paymentMethod.ownerUserId })
    .from(paymentMethod)
    .where(and(eq(paymentMethod.id, id), eq(paymentMethod.spaceId, spaceId)))
    .limit(1);

  if (!found) throw new ForbiddenError('Forma de pago no encontrada');

  // Regla del plan: cada quien edita lo suyo; el dueño del espacio, todo
  if (found.ownerUserId !== userId && role !== 'owner') {
    throw new ForbiddenError('No puedes archivar una forma de pago de otra persona');
  }

  await db.update(paymentMethod).set({ archived: true }).where(eq(paymentMethod.id, id));
}

/** La bolsa de efectivo del espacio (la primera que se creó y no está archivada). */
export async function findCashMethodId(spaceId: string): Promise<string> {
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
  return cash.id;
}