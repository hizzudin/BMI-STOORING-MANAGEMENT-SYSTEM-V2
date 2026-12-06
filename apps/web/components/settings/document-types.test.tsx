import type { DocumentType, DocumentTypeListResponse } from '@bmi/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentTypesApi } from '../../lib/document-types-api';
import { DocumentTypes } from './DocumentTypes';

afterEach(cleanup);

const kir: DocumentType = {
  id: 3,
  code: 'KIR',
  name: 'KIR',
  usualValidityMonths: 6,
  warningDays: 30,
  receiptRequired: true,
  classIds: [1],
  presetId: 12,
};
const stnk: DocumentType = {
  ...kir,
  id: 1,
  code: 'STNK_Annual',
  name: 'STNK annual',
  usualValidityMonths: 12,
  classIds: [],
  presetId: null,
};

const page: DocumentTypeListResponse = {
  documentTypes: [kir, stnk],
  classes: [
    { id: 1, name: 'Tractor head', vehicleCount: 38 },
    { id: 2, name: 'Wingbox rigid', vehicleCount: 6 },
  ],
  allowedActions: ['create', 'edit', 'deactivate'],
  presets: [
    { id: 12, name: 'KIR renewal', version: 2, active: true },
    { id: 30, name: 'Brake job', version: 4, active: true },
    { id: 40, name: 'Old check', version: 1, active: false },
  ],
};

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });

function apiWith(overrides: Partial<DocumentTypesApi> = {}): DocumentTypesApi {
  return {
    list: vi.fn(() => ok(page)),
    create: vi.fn((body) => ok({ documentType: { ...body, id: 9 } })),
    update: vi.fn((id, body) => ok({ documentType: { ...kir, ...body, id } })),
    deactivate: vi.fn(() => ok({ ok: true as const })),
    ...overrides,
  };
}

async function open(api: DocumentTypesApi) {
  await act(async () => {
    render(<DocumentTypes api={api} />);
  });
}

const panel = () => screen.getByRole('region', { name: 'Document type' });

describe('DocumentTypes (REQ-DOC-002, DEC-121)', () => {
  it('REQ-DOC-002 lists each type with its required classes, validity, warning days and receipt', async () => {
    await open(apiWith());
    const row = screen.getByRole('row', { name: /^KIR/ });
    expect(row.textContent).toContain('Tractor head');
    expect(row.textContent).toContain('6 months');
    expect(row.textContent).toContain('30');
    expect(screen.getByRole('row', { name: /STNK annual/ }).textContent).toContain('None');
  });

  it('REQ-DOC-002 DEC-121 ticking a class shows how many vehicles become non-compliant before saving', async () => {
    await open(apiWith());
    const warning = () => within(panel()).queryByText(/non-compliant/);
    expect(warning()).toBeNull();
    fireEvent.click(within(panel()).getByLabelText('Wingbox rigid'));
    expect(warning()?.textContent).toBe(
      'Saving makes 6 vehicles of Wingbox rigid non-compliant until each has a KIR.',
    );
    // A class KIR already needs adds nothing; unticking the new one clears the warning.
    fireEvent.click(within(panel()).getByLabelText('Wingbox rigid'));
    expect(warning()).toBeNull();
  });

  it('C-17 Save sends the fields and the ticked classes; the code stays fixed', async () => {
    const api = apiWith();
    await open(api);
    expect((within(panel()).getByLabelText('Code') as HTMLInputElement).readOnly).toBe(true);
    fireEvent.change(within(panel()).getByLabelText('Warning days'), { target: { value: '45' } });
    fireEvent.click(within(panel()).getByLabelText('Wingbox rigid'));
    fireEvent.click(within(panel()).getByLabelText('Renewal receipt required'));
    await act(async () => {
      fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }));
    });
    expect(api.update).toHaveBeenCalledWith(3, {
      name: 'KIR',
      usualValidityMonths: 6,
      warningDays: 45,
      receiptRequired: false,
      classIds: [1, 2],
      presetId: 12,
    });
    expect(screen.getByRole('status').textContent).toBe('Saved.');
  });

  it('C-31 New document type: a blank record marked New with its code; nothing saved until Save', async () => {
    const api = apiWith();
    await open(api);
    fireEvent.click(screen.getByRole('button', { name: 'New document type' }));
    expect(within(panel()).getByText('New')).toBeTruthy();
    fireEvent.change(within(panel()).getByLabelText('Code'), { target: { value: 'Izin_Trayek' } });
    fireEvent.change(within(panel()).getByLabelText('Name'), { target: { value: 'Izin trayek' } });
    fireEvent.change(within(panel()).getByLabelText('Usual validity (months)'), {
      target: { value: '' },
    });
    expect(api.create).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }));
    });
    expect(api.create).toHaveBeenCalledWith({
      code: 'Izin_Trayek',
      name: 'Izin trayek',
      usualValidityMonths: null,
      warningDays: 30,
      receiptRequired: true,
      classIds: [],
      presetId: null,
    });
  });

  it('C-34 a check fails before sending, and a refusal from the API shows its sentence', async () => {
    const api = apiWith({
      update: vi.fn(() =>
        Promise.resolve({
          ok: false as const,
          status: 409,
          message: 'Another document type already uses this code.',
        }),
      ),
    });
    await open(api);
    fireEvent.change(within(panel()).getByLabelText('Warning days'), { target: { value: '0' } });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('Warning days are at least 1.');
    expect(api.update).not.toHaveBeenCalled();
    fireEvent.change(within(panel()).getByLabelText('Warning days'), { target: { value: '20' } });
    await act(async () => {
      fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }));
    });
    expect(screen.getByRole('alert').textContent).toBe(
      'Another document type already uses this code.',
    );
  });

  it('C-16 Discard changes asks first, then goes back to the saved values', async () => {
    await open(apiWith());
    fireEvent.change(within(panel()).getByLabelText('Warning days'), { target: { value: '12' } });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Discard changes' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Discard your changes?' })).getByRole('button', {
        name: 'Discard',
      }),
    );
    expect((within(panel()).getByLabelText('Warning days') as HTMLInputElement).value).toBe('30');
  });

  it('C-32 Deactivate names what stops, then deactivates', async () => {
    const api = apiWith();
    await open(api);
    fireEvent.click(within(panel()).getByRole('button', { name: 'Deactivate' }));
    const dialog = screen.getByRole('dialog', { name: 'Deactivate KIR?' });
    expect(dialog.textContent).toContain('no longer offered for new documents');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    });
    expect(api.deactivate).toHaveBeenCalledWith(3);
  });

  it('DEC-86 DEC-162 (7) the SPK preset select offers None and the presets, with its hint', async () => {
    const api = apiWith();
    await open(api);
    const select = within(panel()).getByLabelText('SPK preset') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text)).toEqual([
      'None',
      'KIR renewal v2',
      'Brake job v4',
    ]);
    expect(select.value).toBe('12');
    const hint = document.getElementById(select.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe(
      "The SPK an expiry alert drafts starts from this preset (DEC-86); it follows the preset's newest version",
    );
    fireEvent.change(select, { target: { value: '30' } });
    await act(async () => {
      fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }));
    });
    expect(api.update).toHaveBeenCalledWith(3, expect.objectContaining({ presetId: 30 }));
  });

  it('DEC-162 (7) an inactive preset the type still names shows as inactive; None clears it', async () => {
    const api = apiWith({
      list: vi.fn(() => ok({ ...page, documentTypes: [{ ...kir, presetId: 40 }, stnk] })),
    });
    await open(api);
    const select = within(panel()).getByLabelText('SPK preset') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text)).toEqual([
      'None',
      'KIR renewal v2',
      'Brake job v4',
      'Old check v1 (inactive)',
    ]);
    fireEvent.change(select, { target: { value: '' } });
    await act(async () => {
      fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }));
    });
    expect(api.update).toHaveBeenCalledWith(3, expect.objectContaining({ presetId: null }));
  });

  it('C-34 a refused list shows its sentence', async () => {
    await open(
      apiWith({
        list: vi.fn(() =>
          Promise.resolve({
            ok: false as const,
            status: 403,
            message: 'You do not have permission to do this.',
          }),
        ),
      }),
    );
    expect(screen.getByText('You do not have permission to do this.')).toBeTruthy();
  });
});
