import { ActionError } from 'astro:actions';
import { z } from 'astro/zod';
import { parseMoneyToCents } from '@/lib/money';
import { RuleError } from '@/server/errors';
import { ForbiddenError } from '@/server/permissions';

/** Texto de dinero ("$1,234.50") -> centavos. Vacío -> null. */
export const money = z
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

export const day = z.number().int().min(1, 'Entre 1 y 31').max(31, 'Entre 1 y 31').nullish();

export function requireUser(locals: App.Locals) {
  if (!locals.user) throw new ActionError({ code: 'UNAUTHORIZED' });
  return locals.user;
}

/** Traduce errores del servicio a errores de Action. */
export async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ForbiddenError) {
      throw new ActionError({ code: 'NOT_FOUND', message: error.message });
    }
    if (error instanceof RuleError) {
      throw new ActionError({ code: 'BAD_REQUEST', message: error.message });
    }
    throw error;
  }
}