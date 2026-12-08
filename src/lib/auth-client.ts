import { createAuthClient } from 'better-auth/react';

// Sin baseURL usa el mismo dominio de la página
export const authClient = createAuthClient();