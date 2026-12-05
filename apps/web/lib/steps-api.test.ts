// @vitest-environment node
// This test needs no DOM, so it does not wait for jsdom to load.
import { createApiClient } from '@bmi/api-client';
import { describe, expect, it, vi } from 'vitest';
import { newIdempotencyKey, stepsApi } from './steps-api';

function stubbed() {
  const fetchStub = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    ),
  );
  return { fetchStub, api: stepsApi(createApiClient('http://web.test/api', { fetch: fetchStub })) };
}

describe('TASK-204 the step page asks the API through the generated client (DEC-152)', () => {
  it('REQ-ENG-012 the step page reads its step', async () => {
    const { fetchStub, api } = stubbed();
    await api.getWorkspace(9, 3);
    const request = fetchStub.mock.calls[0]?.[0] as Request;
    expect(new URL(request.url).pathname).toBe('/api/spks/9/steps/3');
    expect(request.method).toBe('GET');
  });

  it.each([
    ['start', '/api/spks/9/steps/3/start', {}],
    [
      'startEarlier',
      '/api/spks/9/steps/3/start-earlier',
      { startedAt: '2026-11-04T04:45:00.000Z', reason: 'Forgot_Start' },
    ],
    ['pause', '/api/spks/9/steps/3/pause', { reason: 'Waiting_Parts' }],
    ['resume', '/api/spks/9/steps/3/resume', {}],
    ['submit', '/api/spks/9/steps/3/submit', { fileIds: [] }],
    ['assign', '/api/spks/9/steps/3/assign', { userId: 4, expectedAssigneeId: null }],
    ['release', '/api/spks/9/steps/3/release', { reason: 'Shift ended' }],
    [
      'correctTime',
      '/api/spks/9/steps/3/time-corrections',
      { eventId: 2, newAt: '2026-11-04T09:05:00+07:00', reason: 'x' },
    ],
  ] as const)(
    'NFR-01 %s posts to its route with the Idempotency-Key and the body',
    async (action, path, body) => {
      const { fetchStub, api } = stubbed();
      await (api[action] as (s: number, t: number, b: unknown, k: string) => Promise<unknown>)(
        9,
        3,
        body,
        'key-204',
      );
      const request = fetchStub.mock.calls[0]?.[0] as Request;
      expect(new URL(request.url).pathname).toBe(path);
      expect(request.method).toBe('POST');
      expect(request.headers.get('Idempotency-Key')).toBe('key-204');
      expect(await request.json()).toEqual(body);
    },
  );

  it('REQ-ENG-011 DEC-158 the AssignStep list reads the step assignees', async () => {
    const { fetchStub, api } = stubbed();
    await api.assignees(9, 3);
    const request = fetchStub.mock.calls[0]?.[0] as Request;
    expect(new URL(request.url).pathname).toBe('/api/spks/9/steps/3/assignees');
    expect(request.method).toBe('GET');
  });

  it('NFR-01 every new key is different', () => {
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });
});
