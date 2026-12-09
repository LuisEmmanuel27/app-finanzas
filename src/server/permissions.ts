import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db/client';
import { space, spaceMember } from '@/server/db/schema';

/** Devuelve el espacio y el rol si el usuario es miembro activo; si no, null. */
export async function getMembership(userId: string, spaceId: string) {
  const [row] = await db
    .select({ space, role: spaceMember.role })
    .from(spaceMember)
    .innerJoin(space, eq(space.id, spaceMember.spaceId))
    .where(
      and(
        eq(spaceMember.spaceId, spaceId),
        eq(spaceMember.userId, userId),
        eq(spaceMember.active, true),
      ),
    )
    .limit(1);

  return row ?? null;
}

export class ForbiddenError extends Error {}

/** Igual que getMembership pero lanza error si no es miembro. Para servicios. */
export async function requireMember(userId: string, spaceId: string) {
  const membership = await getMembership(userId, spaceId);
  if (!membership) throw new ForbiddenError('No eres miembro de este espacio');
  return membership;
}