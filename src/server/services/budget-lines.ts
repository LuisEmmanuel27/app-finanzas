import { and, asc, eq } from 'drizzle-orm';
import { scheduleSchema, type Schedule } from '@/lib/schedule';
import { db } from '@/server/db/client';
import { budgetLine, budgetLineAmount, category } from '@/server/db/schema';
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