import { defineConfig } from 'drizzle-kit';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const envFile = process.env.DRIZZLE_ENV;
if(envFile) {
  Object.assign(process.env, parseEnv(readFileSync(envFile, 'utf-8')));
} else {
  try {
    process.loadEnvFile('.env');
  } catch {}
}
console.log(`drizzle-kit -> ${process.env.TURSO_DATABASE_URL}`)

export default defineConfig({
  schema: './src/server/db/schema/index.ts',
  out: './drizzle',
  dialect: 'turso',
  dbCredentials: {
    url: process.env.TURSO_DATABASE_URL!,
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  },
});