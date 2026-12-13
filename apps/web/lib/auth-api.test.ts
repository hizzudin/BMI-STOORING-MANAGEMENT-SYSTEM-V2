// @vitest-environment node
// This test needs no DOM, so it does not wait for jsdom to load.
import { createApiClient } from '@bmi/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { approvalsApi } from './approvals-api';
import { authApi, homeAfterSignIn } from './auth-api';
import { notificationsApi } from './notifications-api';
import { receiptsApi } from './receipts-api';

const user = {
  id: 1,
  name: 'Budi',
  email: 'b@bmi.co.id',
  role: 'Planner' as const,
  mustChangePassword: false,
};

function apiAnswering(status: number, body: unknown) {
  const fetchStub = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  return { api: authApi(createApiClient('http://web.test/api', { fetch: fetchStub })), fetchStub };
}

const requestOf = (stub: ReturnType<typeof vi.fn<typeof fetch>>) =>
  stub.mock.calls[0]?.[0] as Request;

describe('DEC-66 the web reaches the sign-in API through the generated client', () => {
  it('REQ-IAM-001 signs in as the web client and hands back the account', async () => {
    const { api, fetchStub } = apiAnswering(200, { user });
    expect(await api.signIn('b@bmi.co.id', 'truck2026')).toEqual({ ok: true, data: { user } });
    const request = requestOf(fetchStub);
    expect(request.url).toBe('http://web.test/api/auth/sign-in');
    expect(await request.json()).toEqual({
      email: 'b@bmi.co.id',
      password: 'truck2026',
      client: 'web',
    });
  });

  it('C-34 a refusal carries the one sentence of the API', async () => {
    const { api } = apiAnswering(423, { statusCode: 423, message: 'This account is locked.' });
    expect(await api.signIn('b@bmi.co.id', 'x')).toEqual({
      ok: false,
      status: 423,
      message: 'This account is locked.',
    });
  });

  it('C-34 a validation refusal shows its first issue', async () => {
    const { api } = apiAnswering(400, {
      message: 'Validation failed',
      issues: [{ path: 'newPassword', message: 'At least 8 characters with letters and digits.' }],
    });
    const outcome = await api.changePassword({ newPassword: 'x', repeatPassword: 'x' });
    expect(outcome).toEqual({
      ok: false,
      status: 400,
      message: 'At least 8 characters with letters and digits.',
    });
  });

  it('C-34 an answer without a message gets a plain sentence, a dead network another', async () => {
    const { api } = apiAnswering(500, {});
    expect(await api.me()).toEqual({
      ok: false,
      status: 500,
      message: 'Something went wrong. Try again.',
    });
    const offline = authApi(
      createApiClient('http://web.test/api', { fetch: () => Promise.reject(new Error('down')) }),
    );
    expect(await offline.signOut()).toEqual({
      ok: false,
      status: 0,
      message: 'The server cannot be reached. Check the connection and try again.',
    });
  });

  it('DEC-102 forgot and reset password call their routes', async () => {
    const forgot = apiAnswering(200, { ok: true });
    await forgot.api.forgotPassword('b@bmi.co.id');
    expect(requestOf(forgot.fetchStub).url).toBe('http://web.test/api/auth/forgot-password');
    const reset = apiAnswering(200, { ok: true });
    await reset.api.resetPassword({
      token: 't'.repeat(43),
      newPassword: 'fresh2026x',
      repeatPassword: 'fresh2026x',
    });
    expect(requestOf(reset.fetchStub).url).toBe('http://web.test/api/auth/reset-password');
  });

  it('REQ-IAM-009 the first sign-in goes to ChangePassword, any other to the home page', () => {
    expect(homeAfterSignIn({ ...user, mustChangePassword: true })).toBe('/change-password');
    expect(homeAfterSignIn(user)).toBe('/');
  });
});

describe('NFR-05 the access token lives 5 minutes: the browser client renews it (specs/design.md 5.1)', () => {
  const ENDED = { message: 'Your session ended. Sign in again.' };
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  /** A server whose access token is expired until a refresh; `open` false refuses the refresh too. */
  function expiredServer({ open = true } = {}) {
    let renewed = false;
    const calls: { route: string; key: string | null; body: string }[] = [];
    vi.stubGlobal('window', { location: { origin: 'http://web.test' } });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async (input) => {
        const request = input as Request;
        const route = `${request.method} ${new URL(request.url).pathname}`;
        const key = request.headers.get('Idempotency-Key');
        calls.push({ route, key, body: await request.text() });
        if (route === 'POST /api/auth/refresh') {
          renewed = open;
          return open ? answer(200, { user }) : answer(401, ENDED);
        }
        return renewed ? answer(200, { ok: true }) : answer(401, ENDED);
      }),
    );
    return { calls, routes: () => calls.map(({ route }) => route) };
  }

  afterEach(() => vi.unstubAllGlobals());

  it('a change is sent again after one refresh, with the same body and Idempotency-Key', async () => {
    const { calls, routes } = expiredServer();
    expect((await receiptsApi().post(6, { version: 2 } as never, 'key-1')).ok).toBe(true);
    expect(routes()).toEqual([
      'POST /api/goods-receipts/6/post',
      'POST /api/auth/refresh',
      'POST /api/goods-receipts/6/post',
    ]);
    expect(calls[0]).toEqual({ ...calls[2] });
    expect(calls[2]).toMatchObject({ key: 'key-1', body: '{"version":2}' });
  });

  it('calls of different screens that find the token expired together share one refresh', async () => {
    const { routes } = expiredServer();
    const [me, receipt] = await Promise.all([authApi().me(), receiptsApi().get(6)]);
    expect(me.ok && receipt.ok).toBe(true);
    expect(routes().filter((route) => route === 'POST /api/auth/refresh')).toHaveLength(1);
  });

  it('a session that has ended stays refused, after one more try in case another tab renewed it', async () => {
    const { routes } = expiredServer({ open: false });
    expect(await authApi().me()).toEqual({ ok: false, status: 401, message: ENDED.message });
    expect(routes()).toEqual(['GET /api/me', 'POST /api/auth/refresh', 'GET /api/me']);
  });

  it('the counts read every 60 seconds never renew, so 30 minutes without activity still end it', async () => {
    const { routes } = expiredServer();
    expect((await notificationsApi().unreadCount()).ok).toBe(false);
    expect((await approvalsApi().count()).ok).toBe(false);
    expect(routes()).toEqual(['GET /api/notifications/unread-count', 'GET /api/approvals/count']);
  });

  it('a wrong password at sign-in is asked once, without a refresh', async () => {
    const { routes } = expiredServer();
    expect((await authApi().signIn('b@bmi.co.id', 'x')).ok).toBe(false);
    expect(routes()).toEqual(['POST /api/auth/sign-in']);
  });

  it('Sign out reaches the session after 5 minutes too', async () => {
    expiredServer();
    expect((await authApi().signOut()).ok).toBe(true);
  });
});
