import { and, asc, count, eq, sql } from 'drizzle-orm';
import { DEFAULT_CATEGORIES, type Section } from '@/lib/categories';
import { db } from '@/server/db/client';
import { budgetLine, category } from '@/server/db/schema';
import { RuleError } from '@/server/errors';
import { ForbiddenError, requireMember } from '@/server/permissions';

/** Filas listas para insertar. Función pura: la usan el seed y el registro. */
export function defaultCategoryRows(spaceId: string) {
  return DEFAULT_CATEGORIES.map((c, i) => ({
    spaceId,
    name: c.name,
    section: c.section,
    isDefault: true,
    sort: i + 1,
  }));
}

export async function listCategories(userId: string, spaceId: string) {
  await requireMember(userId, spaceId);

  return db
    .select()
    .from(category)
    .where(and(eq(category.spaceId, spaceId), eq(category.archived, false)))
    .orderBy(asc(category.sort), asc(category.name));
}

/** Crea las sugeridas solo si el espacio no tiene ninguna (idempotente). */
export async function seedDefaultCategories(userId: string, spaceId: string) {
  await requireMember(userId, spaceId);

  const [{ total }] = await db
    .select({ total: count() })
    .from(category)
    .where(eq(category.spaceId, spaceId));

  if (total > 0) return;
  await db.insert(category).values(defaultCategoryRows(spaceId));
}

async function findCategory(spaceId: string, id: string) {
  const [found] = await db
    .select()
    .from(category)
    .where(and(eq(category.id, id), eq(category.spaceId, spaceId)))
    .limit(1);

  if (!found) throw new ForbiddenError('Categoría no encontrada');
  return found;
}

export async function createCategory(
  userId: string,
  spaceId: string,
  input: { name: string; section: Section },
) {
  await requireMember(userId, spaceId);

  // La nueva va al final
  const [{ maxSort }] = await db
    .select({ maxSort: sql<number>`coalesce(max(${category.sort}), 0)` })
    .from(category)
    .where(eq(category.spaceId, spaceId));

  const [created] = await db
    .insert(category)
    .values({ spaceId, ...input, sort: maxSort + 1 })
    .returning();

  return created;
}

export async function renameCategory(userId: string, spaceId: string, id: string, name: string) {
  await requireMember(userId, spaceId);
  await findCategory(spaceId, id);
  await db.update(category).set({ name }).where(eq(category.id, id));
}

export async function archiveCategory(userId: string, spaceId: string, id: string) {
  const { role } = await requireMember(userId, spaceId);
  if (role !== 'owner') {
    throw new ForbiddenError('Solo el dueño del espacio puede archivar categorías');
  }
  await findCategory(spaceId, id);

  const [{ active }] = await db
    .select({ active: count() })
    .from(budgetLine)
    .where(and(eq(budgetLine.categoryId, id), eq(budgetLine.status, 'activa')));

  if (active > 0) {
    throw new RuleError(`Tiene ${active} concepto(s) activo(s). Muévelos o desactívalos primero.`);
  }

  await db.update(category).set({ archived: true }).where(eq(category.id, id));
}