import { and, asc, eq, count, desc } from 'drizzle-orm';
import { scheduleSchema, type Schedule } from '@/lib/schedule';
import { db } from '@/server/db/client';
import { budgetLine, budgetLineAmount, category, movement } from '@/server/db/schema';
import { RuleError } from '@/server/errors';
import { ForbiddenError, requireMember } from '@/server/permissions';

/** Todas las partidas del espacio, cada una con sus versiones de monto. */
export async function listBudgetLines(userId: string, spaceId: string) {
  await requireMember(userId, spaceId);

  const lines = await db
    .select()
    .from(budgetLine)
    .where(eq(budgetLine.spaceId, spaceId))
    .orderBy(asc(budgetLine.name));

  // Una sola consulta para todos los montos del espacio (no una por partida)
  const amounts = await db
    .select({
      budgetLineId: budgetLineAmount.budgetLineId,
      amountCents: budgetLineAmount.amountCents,
      effectiveFrom: budgetLineAmount.effectiveFrom,
    })
    .from(budgetLineAmount)
    .innerJoin(budgetLine, eq(budgetLine.id, budgetLineAmount.budgetLineId))
    .where(eq(budgetLine.spaceId, spaceId));

  return lines.map((line) => ({
    ...line,
    amounts: amounts.filter((a) => a.budgetLineId === line.id),
  }));
}

export interface CreateBudgetLineInput {
  categoryId: string;
  name: string;
  schedule: Schedule;
  amountCents: number | null;
  effectiveFrom: string; // YYYY-MM-DD
}

export async function createBudgetLine(
  userId: string,
  spaceId: string,
  input: CreateBudgetLineInput,
) {
  await requireMember(userId, spaceId);

  const [cat] = await db
    .select()
    .from(category)
    .where(
      and(
        eq(category.id, input.categoryId),
        eq(category.spaceId, spaceId),
        eq(category.archived, false),
      ),
    )
    .limit(1);

  if (!cat) throw new ForbiddenError('Categoría no encontrada');
  if (cat.section !== 'ingreso' && cat.section !== 'gasto') {
    throw new RuleError('Por ahora solo ingresos y gastos; deudas y ahorros llegan después.');
  }

  // Defensa extra: nunca guardamos un JSON de frecuencia sin validar
  const schedule = scheduleSchema.parse(input.schedule);
  if (schedule.type !== 'variable' && !input.amountCents) {
    throw new RuleError('Indica el monto');
  }

  const id = crypto.randomUUID();

  // Partida + primer monto: o se guardan los dos o ninguno
  await db.transaction(async (tx) => {
    await tx.insert(budgetLine).values({
      id,
      spaceId,
      categoryId: cat.id,
      name: input.name,
      kind: cat.section, // el tipo sale de la sección de la categoría
      schedule,
    });

    if (input.amountCents) {
      await tx.insert(budgetLineAmount).values({
        budgetLineId: id,
        amountCents: input.amountCents,
        effectiveFrom: input.effectiveFrom,
      });
    }
  });

  return id;
}

/** Busca la partida dentro del espacio; si no está, es "no encontrada". */
async function findLine(spaceId: string, id: string) {
  const [found] = await db
    .select()
    .from(budgetLine)
    .where(and(eq(budgetLine.id, id), eq(budgetLine.spaceId, spaceId)))
    .limit(1);

  if (!found) throw new ForbiddenError('Concepto no encontrado');
  return found;
}

/** Detalle: partida + nombre de su categoría + historial de montos + cuántos movimientos tiene. */
export async function getBudgetLine(userId: string, spaceId: string, id: string) {
  await requireMember(userId, spaceId);

  const [row] = await db
    .select({ line: budgetLine, categoryName: category.name })
    .from(budgetLine)
    .innerJoin(category, eq(category.id, budgetLine.categoryId))
    .where(and(eq(budgetLine.id, id), eq(budgetLine.spaceId, spaceId)))
    .limit(1);

  if (!row) throw new ForbiddenError('Concepto no encontrado');

  const [amounts, [{ total }]] = await Promise.all([
    db
      .select()
      .from(budgetLineAmount)
      .where(eq(budgetLineAmount.budgetLineId, id))
      .orderBy(desc(budgetLineAmount.effectiveFrom)),
    db.select({ total: count() }).from(movement).where(eq(movement.budgetLineId, id)),
  ]);

  return { ...row.line, categoryName: row.categoryName, amounts, movementCount: total };
}

/**
 * Nuevo monto a partir de una fecha. Si ya había una versión en esa misma fecha,
 * se reemplaza (así se corrige un error de captura).
 */
export async function setBudgetLineAmount(
  userId: string,
  spaceId: string,
  id: string,
  amountCents: number,
  effectiveFrom: string,
) {
  await requireMember(userId, spaceId);
  await findLine(spaceId, id);

  await db
    .insert(budgetLineAmount)
    .values({ budgetLineId: id, amountCents, effectiveFrom })
    .onConflictDoUpdate({
      target: [budgetLineAmount.budgetLineId, budgetLineAmount.effectiveFrom],
      set: { amountCents },
    });
}

export async function deleteBudgetLineAmount(
  userId: string,
  spaceId: string,
  id: string,
  amountId: string,
) {
  await requireMember(userId, spaceId);
  await findLine(spaceId, id);

  await db
    .delete(budgetLineAmount)
    .where(and(eq(budgetLineAmount.id, amountId), eq(budgetLineAmount.budgetLineId, id)));
}

export async function setBudgetLineStatus(
  userId: string,
  spaceId: string,
  id: string,
  status: 'activa' | 'inactiva',
) {
  await requireMember(userId, spaceId);
  await findLine(spaceId, id);
  await db.update(budgetLine).set({ status }).where(eq(budgetLine.id, id));
}

/** Borrado definitivo: solo dueño del espacio y solo si no tiene movimientos. */
export async function deleteBudgetLine(userId: string, spaceId: string, id: string) {
  const { role } = await requireMember(userId, spaceId);
  if (role !== 'owner') throw new ForbiddenError('Solo el dueño del espacio puede borrar conceptos');
  await findLine(spaceId, id);

  const [{ total }] = await db
    .select({ total: count() })
    .from(movement)
    .where(eq(movement.budgetLineId, id));

  if (total > 0) {
    throw new RuleError('Este concepto ya tiene movimientos; mejor desactívalo para conservar el historial.');
  }

  // Sus montos se borran solos por el onDelete: 'cascade' de budget_line_amount
  await db.delete(budgetLine).where(eq(budgetLine.id, id));
}