import { sql } from 'drizzle-orm';
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
  check,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import type { Schedule } from '../../../lib/schedule';
import { user } from './auth';
import { space } from './spaces';

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

// Columnas que se repiten en casi todas las tablas
const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const timestamps = {
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().default(now),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(now)
    .$onUpdate(() => new Date()),
};

const spaceId = () =>
  text('space_id')
    .notNull()
    .references(() => space.id, { onDelete: 'cascade' });

// ---------- Formas de pago (plan 5.2) ----------

export const paymentMethod = sqliteTable(
  'payment_method',
  {
    id: id(),
    spaceId: spaceId(),
    // Quién la creó. null = sin dueño con cuenta (ej. "TDC de mamá" en un grupo)
    ownerUserId: text('owner_user_id').references(() => user.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    type: text('type', { enum: ['efectivo', 'tdc', 'ahorro'] }).notNull(),
    // Solo TDC
    cutDay: integer('cut_day'),
    dueDay: integer('due_day'),
    creditLimitCents: integer('credit_limit_cents'),
    idealCapCents: integer('ideal_cap_cents'),
    // Fase 4: compartir con mis grupos
    shared: integer('shared', { mode: 'boolean' }).notNull().default(false),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index('payment_method_space_idx').on(t.spaceId),
    check('payment_method_cut_day', sql`${t.cutDay} is null or ${t.cutDay} between 1 and 31`),
    check('payment_method_due_day', sql`${t.dueDay} is null or ${t.dueDay} between 1 and 31`),
  ],
);

// ---------- Categorías (plan 5.4) ----------

export const category = sqliteTable(
  'category',
  {
    id: id(),
    spaceId: spaceId(),
    name: text('name').notNull(),
    section: text('section', { enum: ['ingreso', 'gasto', 'deuda', 'ahorro'] }).notNull(),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    sort: integer('sort').notNull().default(0),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    ...timestamps,
  },
  (t) => [index('category_space_idx').on(t.spaceId)],
);

// ---------- Partidas: ingresos, gastos, deudas, ahorros (plan 7) ----------

export const budgetLine = sqliteTable(
  'budget_line',
  {
    id: id(),
    spaceId: spaceId(),
    categoryId: text('category_id')
      .notNull()
      .references(() => category.id),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['ingreso', 'gasto', 'deuda', 'ahorro', 'aportacion'] }).notNull(),
    // JSON validado con scheduleSchema (lib/schedule.ts)
    schedule: text('schedule', { mode: 'json' }).$type<Schedule>().notNull(),
    status: text('status', { enum: ['activa', 'inactiva'] }).notNull().default('activa'),
    // Para partidas que crea el sistema (ej. la aportación al grupo en Fase 4)
    systemKey: text('system_key'),
    ...timestamps,
  },
  (t) => [
    index('budget_line_space_idx').on(t.spaceId),
    index('budget_line_category_idx').on(t.categoryId),
  ],
);

/** Montos con vigencia: un aumento crea una fila nueva, no edita la anterior. */
export const budgetLineAmount = sqliteTable(
  'budget_line_amount',
  {
    id: id(),
    budgetLineId: text('budget_line_id')
      .notNull()
      .references(() => budgetLine.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(),
    effectiveFrom: text('effective_from').notNull(), // YYYY-MM-DD
    createdAt: timestamps.createdAt,
  },
  (t) => [
    // Una sola versión por partida y fecha
    uniqueIndex('budget_line_amount_line_date').on(t.budgetLineId, t.effectiveFrom),
    check('budget_line_amount_non_negative', sql`${t.amountCents} >= 0`),
  ],
);

// ---------- Deudas (plan 5.5) ----------

/** Datos de una deuda. La deuda en sí es una partida con kind 'deuda'. */
export const debt = sqliteTable(
  'debt',
  {
    budgetLineId: text('budget_line_id')
      .primaryKey()
      .references(() => budgetLine.id, { onDelete: 'cascade' }),
    creditor: text('creditor'), // a quién se le debe (opcional)
    // Lo que debes. Si ya pagaste parte antes de usar la app, pon solo lo que falta.
    totalCents: integer('total_cents').notNull(),
    // préstamo (3C); compra a plazos (3F); la TDC se calcula aparte (3D)
    origin: text('origin', { enum: ['prestamo', 'plazos'] }).notNull().default('prestamo'),
    ...timestamps,
  },
  (t) => [check('debt_total_positive', sql`${t.totalCents} > 0`)],
);

// ---------- Ahorros (plan 5.6) ----------

/** Meta de un plan de ahorro. El plan en sí es una partida con kind 'ahorro'. */
export const savingGoal = sqliteTable(
  'saving_goal',
  {
    // Una meta por partida: la misma llave es la primaria
    budgetLineId: text('budget_line_id')
      .primaryKey()
      .references(() => budgetLine.id, { onDelete: 'cascade' }),
    targetCents: integer('target_cents'), // opcional: "Japón: $130,000"
    targetDate: text('target_date'), // opcional, YYYY-MM-DD
    ...timestamps,
  },
  (t) => [check('saving_goal_target_positive', sql`${t.targetCents} is null or ${t.targetCents} > 0`)],
);

// ---------- Ajustes de un solo periodo (plan: period_override) ----------

/**
 * Reemplaza el presupuesto calculado de una partida en UN periodo.
 * Sirve para los variables ("esta quincena el gas: $600") o para un mes raro.
 */
export const periodOverride = sqliteTable(
  'period_override',
  {
    id: id(),
    budgetLineId: text('budget_line_id')
      .notNull()
      .references(() => budgetLine.id, { onDelete: 'cascade' }),
    periodKey: text('period_key').notNull(), // "2026-12-Q1" o "2026-12"
    amountCents: integer('amount_cents').notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('period_override_line_period').on(t.budgetLineId, t.periodKey),
    check('period_override_non_negative', sql`${t.amountCents} >= 0`),
  ],
);

// ---------- Movimientos: el dinero real (plan 5.8) ----------

export const movementTypes = [
  'ingreso',
  'gasto',
  'reembolso',
  'pago_deuda',
  'aporte_ahorro',
  'retiro_ahorro',
  'pago_tarjeta',
  'aportacion',
] as const;

export const movement = sqliteTable(
  'movement',
  {
    id: id(),
    spaceId: spaceId(),
    date: text('date').notNull(), // YYYY-MM-DD
    budgetLineId: text('budget_line_id')
      .notNull()
      .references(() => budgetLine.id),
    // Siempre positivo; el tipo decide si suma o resta
    amountCents: integer('amount_cents').notNull(),
    type: text('type', { enum: movementTypes }).notNull(),
    paymentMethodId: text('payment_method_id').references(() => paymentMethod.id),
    description: text('description'),
    notes: text('notes'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    // Reembolso de otro movimiento (referencia a la misma tabla)
    refundOfId: text('refund_of_id').references((): AnySQLiteColumn => movement.id),
    ...timestamps,
  },
  (t) => [
    index('movement_space_date_idx').on(t.spaceId, t.date),
    index('movement_budget_line_idx').on(t.budgetLineId),
    check('movement_amount_positive', sql`${t.amountCents} > 0`),
  ],
);

/**
 * Compra a meses sin intereses (3E): el gasto es un movimiento normal con TDC
 * y aquí se guarda en cuántos meses se paga. Las mensualidades se calculan
 * (lib/msi.ts), no se guardan: así un reembolso las recalcula solo.
 */
export const installmentPlan = sqliteTable(
  'installment_plan',
  {
    id: id(),
    movementId: text('movement_id')
      .notNull()
      .unique()
      .references(() => movement.id, { onDelete: 'cascade' }),
    months: integer('months').notNull(),
    ...timestamps,
  },
  (t) => [check('installment_plan_months', sql`${t.months} between 2 and 48`)],
);

export type PaymentMethod = typeof paymentMethod.$inferSelect;
export type Category = typeof category.$inferSelect;
export type BudgetLine = typeof budgetLine.$inferSelect;
export type BudgetLineAmount = typeof budgetLineAmount.$inferSelect;
export type Movement = typeof movement.$inferSelect;
export type MovementType = (typeof movementTypes)[number];
export type PeriodOverride = typeof periodOverride.$inferSelect;
export type SavingGoal = typeof savingGoal.$inferSelect;
export type InstallmentPlan = typeof installmentPlan.$inferSelect;
export type Debt = typeof debt.$inferSelect;