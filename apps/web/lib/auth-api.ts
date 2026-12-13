import { createApiClient, type ApiClient } from '@bmi/api-client';
import type { SessionUser } from '@bmi/shared';

const UNAUTHORIZED = 401;

/**
 * Answers a 401 of these as it is. A wrong password is no expired token, and the counts read every 60
 * seconds are no activity: renewing for them would keep an unattended session open (NFR-05).
 */
const NEVER_RENEWED = new Set([
  '/api/auth/sign-in',
  '/api/notifications/unread-count',
  '/api/approvals/count',
]);

/** One refresh for every call, of any screen, that finds the token expired at the same time. */
let renewing: Promise<unknown> | undefined;

/**
 * The access token lives 5 minutes: a 401 is answered by one refresh, then the same request again
 * (design.md 5.1). The guard refuses before anything is done, so a change is never made twice.
 */
async function renewingFetch(request: Request): Promise<Response> {
  if (NEVER_RENEWED.has(new URL(request.url).pathname)) return fetch(request);
  const again = request.clone();
  const first = await fetch(request);
  if (first.status !== UNAUTHORIZED) return first;
  renewing ??= fetch(
    new Request(new URL('/api/auth/refresh', request.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      credentials: 'same-origin',
    }),
  )
    .catch(() => undefined)
    .finally(() => {
      renewing = undefined;
    });
  await renewing;
  // Also after a refused refresh: another tab may have just rotated the token.
  return fetch(again);
}

/** The web reaches the API through the same-origin /api proxy, so the session cookies stay HttpOnly. */
export function browserApi(): ApiClient {
  return createApiClient(`${window.location.origin}/api`, {
    credentials: 'same-origin',
    fetch: renewingFetch,
  });
}

export type Outcome<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

const NETWORK_MESSAGE = 'The server cannot be reached. Check the connection and try again.';

/** One sentence from the API (C-34), or a generic one when the answer carries none. */
export async function settle<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<Outcome<T>> {
  try {
    const { data, error, response } = await call;
    if (response.ok && data !== undefined) return { ok: true, data };
    const message = error as { message?: unknown; issues?: { message: string }[] } | undefined;
    const text =
      message?.issues?.[0]?.message ??
      (typeof message?.message === 'string' ? message.message : 'Something went wrong. Try again.');
    return { ok: false, status: response.status, message: text };
  } catch {
    return { ok: false, status: 0, message: NETWORK_MESSAGE };
  }
}

/** Without a client, one is made on the first call: calls run in the browser, never while rendering on the server. */
export function authApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  return {
    signIn: (email: string, password: string) =>
      settle(client().POST('/auth/sign-in', { body: { email, password, client: 'web' } })),
    me: () => settle(client().GET('/me')),
    changePassword: (body: {
      currentPassword?: string;
      newPassword: string;
      repeatPassword: string;
    }) => settle(client().POST('/auth/change-password', { body })),
    forgotPassword: (email: string) =>
      settle(client().POST('/auth/forgot-password', { body: { email } })),
    resetPassword: (body: { token: string; newPassword: string; repeatPassword: string }) =>
      settle(client().POST('/auth/reset-password', { body })),
    signOut: () => settle(client().POST('/auth/sign-out')),
  };
}

export type AuthApi = ReturnType<typeof authApi>;

/** ui-action-map WebLogin: first sign-in → ChangePassword; otherwise the role's home page. */
export function homeAfterSignIn(user: SessionUser): string {
  if (user.mustChangePassword) return '/change-password';
  return '/';
}
