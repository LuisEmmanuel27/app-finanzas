import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db/client';
import { category, paymentMethod, space, spaceMember } from '@/server/db/schema';
import { defaultCategoryRows } from './categories';

/**
 * Devuelve el id del espacio personal del usuario y lo crea si no existe.
 * Es "idempotente": llamarla 1 o 10 veces deja el mismo resultado.
 */
export async function ensurePersonalSpace(userId: string): Promise<string> {
  const [existing] = await db
    .select({ id: space.id })
    .from(space)
    .where(and(eq(space.ownerId, userId), eq(space.type, 'personal')))
    .limit(1);

  if (existing) return existing.id;

  const id = crypto.randomUUID();

  // Espacio + membresía van juntos: o se guardan los dos o ninguno
  await db.transaction(async (tx) => {
    await tx.insert(space).values({ id, name: 'Personal', type: 'personal', ownerId: userId });
    await tx.insert(spaceMember).values({ spaceId: id, userId, role: 'owner' });
    await tx.insert(paymentMethod).values({ spaceId: id, ownerUserId: userId, name: 'Efectivo', type: 'efectivo' });
    await tx.insert(category).values(defaultCategoryRows(id));
  });

  return id;
}