import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { createCardPayment } from '@/server/services/cards';
import { money, requireUser, run } from './shared';

export const cards = {
  pay: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        id: z.string().min(1), // la forma de pago (TDC)
        amount: money,
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida'),
        notes: z.string().trim().max(500, 'Máximo 500 caracteres').nullish(),
      })
      .superRefine((data, ctx) => {
        if (!data.amount) {
          ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Indica un monto mayor a 0' });
        }
      }),
    handler: async ({ spaceId, id, amount, date, notes }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() =>
        createCardPayment(user.id, spaceId, id, { amountCents: amount ?? 0, date, notes: notes || null }),
      );
    },
  }),
};