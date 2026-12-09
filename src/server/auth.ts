import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import {
  BETTER_AUTH_SECRET,
  BETTER_AUTH_URL,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  ALLOWED_EMAILS,
} from 'astro:env/server';
import { db } from './db/client';
import { ensurePersonalSpace } from './services/spaces';
import * as schema from './db/schema';

export const allowedEmails = new Set(
  ALLOWED_EMAILS.split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);

export const isAllowedEmail = (email: string) => allowedEmails.has(email.toLowerCase());

export const auth = betterAuth({
  secret: BETTER_AUTH_SECRET,
  baseURL: BETTER_AUTH_URL,
  database: drizzleAdapter(db, { provider: 'sqlite', schema }),
  socialProviders: {
    google: {
      clientId: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      prompt: 'select_account', // deja elegir cuenta si tienes varias
    },
  },
  databaseHooks: {
    user: {
      create: {
        // Corre justo antes de guardar un usuario NUEVO.
        before: async (user) => {
          if (!isAllowedEmail(user.email)) {
            throw new APIError('FORBIDDEN', { message: 'Correo no autorizado' });
          }
          return { data: user };
        },
        // Corre justo después de guardar un usuario NUEVO.
        after: async (user) => {
          await ensurePersonalSpace(user.id);
        }
      },
    },
  },
});