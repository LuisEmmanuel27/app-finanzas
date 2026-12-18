import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { BudgetAlert } from '@/lib/budget';
import { buildCardSummary } from '@/lib/cards';
import { formatDate, todayISO } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { db } from '@/server/db/client';
import { budgetLine, category, installmentPlan, movement, paymentMethod } from '@/server/db/schema';
import { RuleError } from '@/server/errors';
import { ForbiddenError, requireMember } from '@/server/permissions';
import { findCashMethodId } from './payment-methods';
import { cardCharges } from '@/lib/msi';

type CardMethod = typeof paymentMethod.$inferSelect;

/** La clave con que el sistema reconoce la partida "Pago TDC ..." de cada tarjeta. */
const cardKey = (methodId: string) => `tdc:${methodId}`;

/**
 * Cada tarjeta tiene una partida de sistema (kind 'deuda') a la que van sus pagos.
 * Así el pago aparece en la sección Deudas de la tabla. Se crea la primera vez que hace falta.
 */
async function ensureCardLine(spaceId: string, method: CardMethod): Promise<string> {
  const key = cardKey(method.id);
  const [found] = await db
    .select({ id: budgetLine.id })
    .from(budgetLine)
    .where(and(eq(budgetLine.spaceId, spaceId), eq(budgetLine.systemKey, key)))
    .limit(1);
  if (found) return found.id;

  const [debtCategory] = await db
    .select({ id: category.id })
    .from(category)
    .where(and(eq(category.spaceId, spaceId), eq(category.section, 'deuda'), eq(category.archived, false)))
    .orderBy(asc(category.sort))
    .limit(1);
  if (!debtCategory) throw new RuleError('Necesitas una categoría de Deudas para las tarjetas.');

  const id = crypto.randomUUID();
  await db.insert(budgetLine).values({
    id,
    spaceId,
    categoryId: debtCategory.id,
    name: `Pago ${method.name}`,
    kind: 'deuda',
    schedule: { type: 'variable' },
    systemKey: key,
  });
  return id;
}

/**
 * Lo que la tarjeta te ha cargado (compras +, reembolsos −, MSI mes por mes)
 * y todo lo que se le ha pagado.
 */
async function loadCardMoney(method: CardMethod, lineId: string) {
  const [rows, [paid]] = await Promise.all([
    db
      .select({
        id: movement.id,
        date: movement.date,
        type: movement.type,
        amountCents: movement.amountCents,
        refundOfId: movement.refundOfId,
        msiMonths: installmentPlan.months,
      })
      .from(movement)
      .leftJoin(installmentPlan, eq(installmentPlan.movementId, movement.id))
      .where(and(eq(movement.paymentMethodId, method.id), inArray(movement.type, ['gasto', 'reembolso']))),
    db
      .select({ total: sql<number>`coalesce(sum(${movement.amountCents}), 0)` })
      .from(movement)
      .where(and(eq(movement.budgetLineId, lineId), eq(movement.type, 'pago_tarjeta'))),
  ]);
  return { charges: cardCharges(rows), paidCents: Number(paid.total) };
}

const sumCharges = (charges: { amountCents: number }[]) =>
  charges.reduce((t, c) => t + Number(c.amountCents), 0);

/** Todo lo que debes hoy a la tarjeta: compras − reembolsos − pagos. */
async function getCardBalance(spaceId: string, method: CardMethod): Promise<number> {
  const lineId = await ensureCardLine(spaceId, method);
  const { charges, paidCents } = await loadCardMoney(method, lineId);
  return sumCharges(charges) - paidCents;
}

/**
 * Antes de registrar una compra con TDC: que no pase del límite de crédito.
 * Si la tarjeta no tiene límite capturado, no se valida.
 */
export async function assertCreditAvailable(spaceId: string, method: CardMethod, amountCents: number) {
  if (method.type !== 'tdc' || method.creditLimitCents == null) return;
  const available = method.creditLimitCents - (await getCardBalance(spaceId, method));
  if (amountCents > available) {
    throw new RuleError(
      available > 0
        ? `Solo te quedan ${formatCents(available)} de crédito en ${method.name}.`
        : `${method.name} no tiene crédito disponible.`,
    );
  }
}

async function listCardMethods(spaceId: string) {
  return db
    .select()
    .from(paymentMethod)
    .where(and(eq(paymentMethod.spaceId, spaceId), eq(paymentMethod.type, 'tdc'), eq(paymentMethod.archived, false)))
    .orderBy(asc(paymentMethod.name));
}

/** Cada TDC con sus cortes: cuánto pagar, para cuándo y lo que llevas en el corte abierto. */
export async function listCards(userId: string, spaceId: string) {
  await requireMember(userId, spaceId);
  const today = todayISO();

  const methods = await listCardMethods(spaceId);
  return Promise.all(
    methods.map(async (method) => {
      const lineId = await ensureCardLine(spaceId, method);
      const { charges, paidCents } = await loadCardMoney(method, lineId);
      const summary =
        method.cutDay && method.dueDay
          ? buildCardSummary(charges, paidCents, method.cutDay, method.dueDay, today)
          : null; // sin corte no se puede calcular
      const balanceCents = sumCharges(charges) - paidCents;
      const limit = method.creditLimitCents;
      return {
        id: method.id,
        name: method.name,
        cutDay: method.cutDay,
        dueDay: method.dueDay,
        summary,
        balanceCents, // se sabe aunque falte el día de corte
        creditLimitCents: limit,
        availableCents: limit == null ? null : Math.max(0, limit - balanceCents),
      };
    }),
  );
}

/** Alertas de hoy: lo que vence pronto o ya venció. Para el Resumen del periodo actual. */
export async function getCardAlerts(userId: string, spaceId: string): Promise<BudgetAlert[]> {
  const cards = await listCards(userId, spaceId);
  const overdue: BudgetAlert[] = [];
  const upcoming: BudgetAlert[] = [];

  for (const card of cards) {
    for (const st of card.summary?.statements ?? []) {
      const amount = formatCents(st.pendingCents);
      const due = formatDate(st.dueDate);
      if (st.status === 'vencido') {
        overdue.push({ kind: 'tarjeta', level: 'danger', message: `${card.name}: ${amount} vencido desde el ${due}` });
      } else if (st.status === 'por_pagar') {
        upcoming.push({ kind: 'tarjeta', level: 'warning', message: `${card.name}: paga ${amount} antes del ${due}` });
      }
    }
  }
  return [...overdue, ...upcoming]; // lo vencido primero
}

/** Pago a la tarjeta desde tu efectivo. Baja lo que debes; no es un gasto nuevo. */
export async function createCardPayment(
  userId: string,
  spaceId: string,
  methodId: string,
  input: { amountCents: number; date: string; notes: string | null },
) {
  await requireMember(userId, spaceId);

  const [method] = await db
    .select()
    .from(paymentMethod)
    .where(and(eq(paymentMethod.id, methodId), eq(paymentMethod.spaceId, spaceId), eq(paymentMethod.type, 'tdc')))
    .limit(1);
  if (!method) throw new ForbiddenError('Tarjeta no encontrada');

  const lineId = await ensureCardLine(spaceId, method);
  const balance = await getCardBalance(spaceId, method);
  if (input.amountCents > balance) {
    throw new RuleError(
      balance > 0 ? `Solo debes ${formatCents(balance)} a esta tarjeta.` : 'Esta tarjeta no tiene saldo pendiente.',
    );
  }

  await db.insert(movement).values({
    spaceId,
    date: input.date,
    budgetLineId: lineId,
    amountCents: input.amountCents,
    type: 'pago_tarjeta',
    paymentMethodId: await findCashMethodId(spaceId),
    description: `Pago ${method.name}`,
    notes: input.notes,
    createdBy: userId,
  });
}