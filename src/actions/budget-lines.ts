import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { FREQUENCIES, scheduleFromForm } from '@/lib/schedule-form';
import { createBudgetLine, deleteBudgetLine, deleteBudgetLineAmount, setBudgetLineAmount, setBudgetLineStatus } from '@/server/services/budget-lines';
import { money, requireUser, run } from './shared';
import { deletePeriodOverride, setPeriodOverride } from '@/server/services/budget';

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

  setAmount: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        id: z.string().min(1),
        amount: money,
        effectiveFrom: z
          .string({ error: 'Elige la fecha' })
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida'),
      })
      .superRefine((data, ctx) => {
        if (data.amount == null) {
          ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Indica el monto' });
        }
      }),
    handler: async ({ spaceId, id, amount, effectiveFrom }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => setBudgetLineAmount(user.id, spaceId, id, amount ?? 0, effectiveFrom));
    },
  }),

  deleteAmount: defineAction({
    accept: 'form',
    input: z.object({ spaceId: z.string().min(1), id: z.string().min(1), amountId: z.string().min(1) }),
    handler: async ({ spaceId, id, amountId }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => deleteBudgetLineAmount(user.id, spaceId, id, amountId));
    },
  }),

  setStatus: defineAction({
    accept: 'form',
    input: z.object({
      spaceId: z.string().min(1),
      id: z.string().min(1),
      status: z.enum(['activa', 'inactiva']),
    }),
    handler: async ({ spaceId, id, status }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => setBudgetLineStatus(user.id, spaceId, id, status));
    },
  }),

  remove: defineAction({
    accept: 'form',
    input: z.object({
      spaceId: z.string().min(1),
      id: z.string().min(1),
      // Checkbox: marcada = true, sin marcar = false
      confirm: z.boolean().refine((v) => v, 'Marca la casilla para confirmar'),
    }),
    handler: async ({ spaceId, id }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => deleteBudgetLine(user.id, spaceId, id));
    },
  }),

  setOverride: defineAction({
    accept: 'form',
    input: z
      .object({
        spaceId: z.string().min(1),
        id: z.string().min(1),
        periodKey: z.string().min(1),
        amount: money,
      })
      .superRefine((data, ctx) => {
        if (data.amount == null) {
          ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Indica el monto' });
        }
      }),
    handler: async ({ spaceId, id, periodKey, amount }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => setPeriodOverride(user.id, spaceId, id, periodKey, amount ?? 0));
    },
  }),

  removeOverride: defineAction({
    accept: 'form',
    input: z.object({
      spaceId: z.string().min(1),
      id: z.string().min(1),
      periodKey: z.string().min(1),
    }),
    handler: async ({ spaceId, id, periodKey }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => deletePeriodOverride(user.id, spaceId, id, periodKey));
    },
  }),
};