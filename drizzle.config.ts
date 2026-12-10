import { defineConfig } from 'drizzle-kit';

// drizzle-kit corre fuera de Astro, así que cargamos .env nosotros (Node 22 lo trae integrado).
// Si no hay .env (por ejemplo en un servidor), las variables vienen del entorno.
try {
  process.loadEnvFile(process.env.DRIZZLE_ENV ?? '.env');
} catch {}

export default defineConfig({
  schema: './src/server/db/schema/index.ts',
  out: './drizzle',
  dialect: 'turso',
  dbCredentials: {
    url: process.env.TURSO_DATABASE_URL!,
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  },
});