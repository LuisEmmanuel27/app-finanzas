import { defineMiddleware } from 'astro:middleware';
import { auth, isAllowedEmail } from '@/server/auth';
import { getMembership } from '@/server/permissions';

// Rutas que se pueden ver sin sesión
const PUBLIC_PATHS = ['/login', '/api/auth'];

const isPublic = (pathname: string) =>
  PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export const onRequest = defineMiddleware(async (context, next) => {
  // Lee la cookie de sesión y busca la sesión en la base
  const result = await auth.api.getSession({ headers: context.request.headers });

  context.locals.user = result?.user ?? null;
  context.locals.session = result?.session ?? null;

  const { pathname } = context.url;
  if (isPublic(pathname)) return next();

  const user = context.locals.user;
  if (!user || !isAllowedEmail(user.email)) {
    // A una API se le responde 401; a una página se le redirige
    if (pathname.startsWith('/api/')) {
      return new Response('No autorizado', { status: 401 });
    }
    return context.redirect('/login');
  }

  if(pathname.startsWith('/e/')) {
    const spaceId = pathname.split('/')[2];
    const membership = spaceId ? await getMembership(user.id, spaceId) : null;

    if(!membership) return new Response('No encontrado', { status: 404 });

    context.locals.space = membership?.space;
    context.locals.role = membership?.role;
  }

  return next();
});