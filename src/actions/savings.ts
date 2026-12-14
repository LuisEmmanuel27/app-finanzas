import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { createSavingMovement, setSavingGoal } from '@/server/services/savings';
import { money, requireUser, run } from './shared';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida');

export const savings = {
  move: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        id: z.string().min(1),
        kind: z.enum(['aporte', 'retiro'], { error: 'Elige aportar o retirar' }),
        amount: money,
        date,
        notes: z.string().trim().max(500, 'Máximo 500 caracteres').nullish(),
      })
      .superRefine((data, ctx) => {
        if (!data.amount) {
          ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Indica un monto mayor a 0' });
        }
      }),
    handler: async ({ spaceId, id, kind, amount, date, notes }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() =>
        createSavingMovement(user.id, spaceId, id, {
          kind,
          amountCents: amount ?? 0,
          date,
          notes: notes || null,
        }),
      );
    },
  }),

  setGoal: defineAction({
    accept: 'form',
    input: z.object({
      spaceId: z.string().min(1),
      id: z.string().min(1),
      target: money, // vacío = sin monto meta
      targetDate: date.nullish(), // vacío = sin fecha
    }),
    handler: async ({ spaceId, id, target, targetDate }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() =>
        setSavingGoal(user.id, spaceId, id, { targetCents: target, targetDate: targetDate ?? null }),
      );
    },
  }),
};