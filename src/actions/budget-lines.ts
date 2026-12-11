import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { FREQUENCIES, scheduleFromForm } from '@/lib/schedule-form';
import { createBudgetLine } from '@/server/services/budget-lines';
import { money, requireUser, run } from './shared';

export const budgetLines = {
  create: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        categoryId: z.string({ error: 'Elige una categoría' }).min(1, 'Elige una categoría'),
        name: z
          .string({ error: 'Escribe un nombre' })
          .trim()
          .min(1, 'Escribe un nombre')
          .max(60, 'Máximo 60 caracteres'),
        frequency: z.enum(FREQUENCIES, { error: 'Elige la frecuencia' }),
        day: z.string().nullish(),
        days: z.string().nullish(),
        parity: z.enum(['pares', 'impares']).nullish(),
        month: z.number().int().nullish(),
        weekday: z.number().int().nullish(),
        amount: money,
        effectiveFrom: z
          .string({ error: 'Elige la fecha' })
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida'),
      })
      .superRefine((data, ctx) => {
        const result = scheduleFromForm(data);
        if (!result.ok) {
          ctx.addIssue({ code: 'custom', path: [result.field], message: result.message });
        }
        if (data.frequency !== 'variable' && !data.amount) {
          ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Indica el monto' });
        }
      }),
    handler: async (input, ctx) => {
      const user = requireUser(ctx.locals);
      const result = scheduleFromForm(input);
      if (!result.ok) throw new ActionError({ code: 'BAD_REQUEST', message: result.message });

      return run(() =>
        createBudgetLine(user.id, input.spaceId, {
          categoryId: input.categoryId,
          name: input.name,
          schedule: result.schedule,
          amountCents: input.amount,
          effectiveFrom: input.effectiveFrom,
        }),
      );
    },
  }),
};