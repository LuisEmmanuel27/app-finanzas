import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { createMovement, createRefund, deleteMovement } from '@/server/services/movements';
import { money, requireUser, run } from './shared';
import { MSI_OPTIONS } from '@/lib/msi';

const msiMonths = z.coerce
  .number()
  .int()
  .refine((n) => n === 0 || (MSI_OPTIONS as readonly number[]).includes(n), 'Elige los meses')
  .optional();

export const movements = {
  create: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        budgetLineId: z.string({ error: 'Elige un concepto' }).min(1, 'Elige un concepto'),
        paymentMethodId: z
          .string({ error: 'Elige la forma de pago' })
          .min(1, 'Elige la forma de pago'),
        amount: money,
        date: z.string({ error: 'Elige la fecha' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida'),
        description: z.string().trim().max(100, 'Máximo 100 caracteres').nullish(),
        notes: z.string().trim().max(500, 'Máximo 500 caracteres').nullish(),
        msiMonths,
      })
      .superRefine((data, ctx) => {
        if (!data.amount) {
          ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Indica un monto mayor a 0' });
        }
      }),
    handler: async ({ spaceId, amount, description, notes, msiMonths, ...input }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() =>
        createMovement(user.id, spaceId, {
          ...input,
          amountCents: amount ?? 0,
          description: description || null,
          notes: notes || null,
          msiMonths: msiMonths || null, // "" (de contado) llega como 0
        }),
      );
      // La página usa la fecha para mostrarte el periodo donde quedó
      return { date: input.date };
    },
  }),

  remove: defineAction({
    accept: 'form',
    input: z.object({ spaceId: z.string().min(1), id: z.string().min(1) }),
    handler: async ({ spaceId, id }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => deleteMovement(user.id, spaceId, id));
    },
  }),

  refund: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        id: z.string().min(1),
        amount: money,
        date: z.string({ error: 'Elige la fecha' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida'),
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
        createRefund(user.id, spaceId, id, { date, amountCents: amount ?? 0, notes: notes || null }),
      );
      return { date };
    },
  }),
};