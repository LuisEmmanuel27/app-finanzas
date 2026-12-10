import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { archivePaymentMethod, createPaymentMethod } from '@/server/services/payment-methods';
import { day, money, requireUser, run } from './shared';

export const paymentMethods = {
  create: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        name: z
          .string({ error: 'Escribe un nombre' })
          .trim()
          .min(1, 'Escribe un nombre')
          .max(60, 'Máximo 60 caracteres'),
        type: z.enum(['efectivo', 'tdc'], { error: 'Elige un tipo' }),
        cutDay: day,
        dueDay: day,
        creditLimit: money,
        idealCap: money,
      })
      .superRefine((data, ctx) => {
        // Reglas que dependen de otro campo
        if (data.type !== 'tdc') return;
        if (!data.cutDay) {
          ctx.addIssue({ code: 'custom', path: ['cutDay'], message: 'Indica el día de corte' });
        }
        if (!data.dueDay) {
          ctx.addIssue({ code: 'custom', path: ['dueDay'], message: 'Indica el día límite de pago' });
        }
      }),
    handler: async ({ spaceId, ...input }, ctx) => {
      const user = requireUser(ctx.locals);
      return run(() => createPaymentMethod(user.id, spaceId, input));
    },
  }),

  archive: defineAction({
    accept: 'form',
    input: z.object({ spaceId: z.string().min(1), id: z.string().min(1) }),
    handler: async ({ spaceId, id }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => archivePaymentMethod(user.id, spaceId, id));
    },
  }),
}