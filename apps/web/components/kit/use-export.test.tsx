import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Outcome } from '../../lib/auth-api';
import type { DownloadFile } from '../../lib/export-file';
import { useExport } from './use-export';

// TASK-304 (specs/design.md 5.41, NFR-03): what every export does while its file is made.

const done: Outcome<DownloadFile> = {
  ok: true,
  data: { blob: new Blob(['x']), fileName: 'card.xlsx' },
};
let names: string[];
beforeEach(() => {
  names = [];
  URL.createObjectURL = vi.fn(() => 'blob:card');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('REQ-INV-008 saves the file under its name and is done', async () => {
  const onDone = vi.fn();
  const { result } = renderHook(() => useExport(onDone));
  await act(() => result.current.run(() => Promise.resolve(done)));
  expect(names).toEqual(['card.xlsx']);
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(result.current).toMatchObject({ busy: false, refusal: null });
});

it('C-34 keeps the sentence of a refusal until the next try', async () => {
  const onDone = vi.fn();
  const { result } = renderHook(() => useExport(onDone));
  await act(() =>
    result.current.run(() => Promise.resolve({ ok: false, status: 400, message: 'No.' })),
  );
  expect(result.current).toMatchObject({ busy: false, refusal: 'No.' });
  expect(onDone).not.toHaveBeenCalled();
  await act(() => result.current.run(() => Promise.resolve(done)));
  expect(result.current.refusal).toBeNull();
});

it('NFR-01 pressed twice, it asks once', async () => {
  const { result } = renderHook(() => useExport(vi.fn()));
  const load = vi.fn(() => Promise.resolve(done));
  await act(async () => {
    await Promise.all([result.current.run(load), result.current.run(load)]);
  });
  expect(load).toHaveBeenCalledTimes(1);
  expect(names).toEqual(['card.xlsx']);
});

it('C-14 closed while the file is made, it saves nothing', async () => {
  const onDone = vi.fn();
  let answer: (outcome: Outcome<DownloadFile>) => void = () => {};
  const { result, unmount } = renderHook(() => useExport(onDone));
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.run(() => new Promise((resolve) => (answer = resolve)));
  });
  expect(result.current.busy).toBe(true);
  unmount();
  answer(done);
  await running;
  expect(names).toEqual([]);
  expect(onDone).not.toHaveBeenCalled();
});
