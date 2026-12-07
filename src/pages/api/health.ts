import type { APIRoute } from 'astro';
import { sql } from 'drizzle-orm';
import { db } from '@/server/db/client';

export const GET: APIRoute = async () => {
  const result = await db.all(sql`select 1 as ok`);
  return Response.json({ db: 'ok', result });
};