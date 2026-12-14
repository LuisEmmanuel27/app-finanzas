import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { createDebtPayment, setDebtInfo } from '@/server/services/debts';
import { money, requireUser, run } from './shared';

export const debts = {
  pay: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        id: z.string().min(1),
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
        createDebtPayment(user.id, spaceId, id, { amountCents: amount ?? 0, date, notes: notes || null }),
      );
    },
  }),

  setInfo: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        id: z.string().min(1),
        total: money,
        creditor: z.string().trim().max(60, 'Máximo 60 caracteres').nullish(),
      })
      .superRefine((data, ctx) => {
        if (!data.total) {
          ctx.addIssue({ code: 'custom', path: ['total'], message: 'Indica cuánto debes' });
        }
      }),
    handler: async ({ spaceId, id, total, creditor }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() =>
        setDebtInfo(user.id, spaceId, id, { totalCents: total ?? 0, creditor: creditor || null }),
      );
    },
  }),
};