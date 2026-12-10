import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { parseMoneyToCents } from '@/lib/money';
import { ForbiddenError } from '@/server/permissions';
import {
  archivePaymentMethod,
  createPaymentMethod,
} from '@/server/services/payment-methods';

// ---------- Piezas de validación reutilizables ----------

/** Texto de dinero ("$1,234.50") -> centavos. Vacío -> null. */
const money = z
  .string()
  .trim()
  .nullish()
  .transform((value, ctx) => {
    if (!value) return null;
    const cents = parseMoneyToCents(value);
    if (cents === null) {
      ctx.addIssue({ code: 'custom', message: 'Monto no válido' });
      return z.NEVER;
    }
    return cents;
  });

const day = z.number().int().min(1, 'Entre 1 y 31').max(31, 'Entre 1 y 31').nullish();

// ---------- Utilidades ----------

function requireUser(locals: App.Locals) {
  if (!locals.user) throw new ActionError({ code: 'UNAUTHORIZED' });
  return locals.user;
}

/** Traduce errores del servicio a errores de Action. */
async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ForbiddenError) {
      throw new ActionError({ code: 'NOT_FOUND', message: error.message });
    }
    throw error;
  }
}

// ---------- Acciones ----------

export const server = {
  paymentMethods: {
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
  },
};