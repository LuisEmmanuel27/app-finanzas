import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { SECTIONS } from '@/lib/categories';
import {
  archiveCategory,
  createCategory,
  renameCategory,
  seedDefaultCategories,
} from '@/server/services/categories';
import { requireUser, run } from './shared';

const name = z
  .string({ error: 'Escribe un nombre' })
  .trim()
  .min(1, 'Escribe un nombre')
  .max(40, 'Máximo 40 caracteres');

const ref = { spaceId: z.string().min(1), id: z.string().min(1) };

export const categories = {
  seedDefaults: defineAction({
    accept: 'form',
    input: z.object({ spaceId: z.string().min(1) }),
    handler: async ({ spaceId }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => seedDefaultCategories(user.id, spaceId));
    },
  }),

  create: defineAction({
    accept: 'form',
    input: z.object({
      spaceId: z.string().min(1),
      name,
      section: z.enum(SECTIONS, { error: 'Elige una sección' }),
    }),
    handler: async ({ spaceId, ...input }, ctx) => {
      const user = requireUser(ctx.locals);
      return run(() => createCategory(user.id, spaceId, input));
    },
  }),

  rename: defineAction({
    accept: 'form',
    input: z.object({ ...ref, name }),
    handler: async ({ spaceId, id, name }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => renameCategory(user.id, spaceId, id, name));
    },
  }),

  archive: defineAction({
    accept: 'form',
    input: z.object(ref),
    handler: async ({ spaceId, id }, ctx) => {
      const user = requireUser(ctx.locals);
      await run(() => archiveCategory(user.id, spaceId, id));
    },
  }),
};