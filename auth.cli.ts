// Config mínima SOLO para generar el esquema con el CLI de Better Auth.
// Si agregamos plugins de Better Auth en src/server/auth.ts, hay que reflejarlos aquí.
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/libsql';

export const auth = betterAuth({
  database: drizzleAdapter(drizzle({ connection: { url: 'file:local.db' } }), {
    provider: 'sqlite',
  }),
});