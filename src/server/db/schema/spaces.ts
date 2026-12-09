import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, primaryKey, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { user } from './auth';

// Mismo formato de fecha que usan las tablas de Better Auth (milisegundos)
const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

export const space = sqliteTable(
  'space',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    type: text('type', { enum: ['personal', 'familiar'] }).notNull(),
    periodType: text('period_type', { enum: ['quincenal', 'mensual'] })
      .notNull()
      .default('quincenal'),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().default(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(now)
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // Solo UN espacio personal por usuario (índice parcial de SQLite)
    uniqueIndex('space_one_personal_per_user')
      .on(t.ownerId)
      .where(sql`type = 'personal'`),
  ],
);

export const spaceMember = sqliteTable(
  'space_member',
  {
    spaceId: text('space_id')
      .notNull()
      .references(() => space.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'member'] }).notNull(),
    // Para la Fase 4 (aportación topada al grupo). En personal queda null.
    contributionCapCents: integer('contribution_cap_cents'),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    joinedAt: integer('joined_at', { mode: 'timestamp_ms' }).notNull().default(now),
  },
  (t) => [
    // Una persona aparece una sola vez por espacio
    primaryKey({ columns: [t.spaceId, t.userId] }),
    // Para buscar rápido "¿en qué espacios está este usuario?"
    index('space_member_user_idx').on(t.userId),
  ],
);

export type Space = typeof space.$inferSelect;
export type SpaceMember = typeof spaceMember.$inferSelect;