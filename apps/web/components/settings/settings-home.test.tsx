import type { PermissionCode } from '@bmi/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CapabilitiesProvider } from '../shell/capabilities';
import { SettingsHome } from './SettingsHome';

afterEach(cleanup);

const renderWith = (codes: PermissionCode[]) =>
  render(
    <CapabilitiesProvider capabilities={new Set(codes)}>
      <SettingsHome />
    </CapabilitiesProvider>,
  );

describe('TASK-215 Settings home (REQ-REG-008, DEC-150, DEC-151)', () => {
  it('REQ-REG-008 DEC-151 the Modules card shows after SPK presets only with registry.manage', () => {
    renderWith(['registry.manage']);
    const cards = screen.getAllByRole('link').map((link) => link.textContent);
    expect(cards.slice(0, 2)).toEqual(['SPK presets', 'Modules']);
    expect(screen.getByRole('link', { name: 'Modules' }).getAttribute('href')).toBe(
      '/settings/modules',
    );
  });

  it('REQ-REG-008 DEC-151 without registry.manage there is no Modules card', () => {
    renderWith(['masterdata.manage']);
    expect(screen.queryByRole('link', { name: 'Modules' })).toBeNull();
    // TASK-208 (DEC-163): SPK presets also needs registry.manage.
    expect(screen.queryByRole('link', { name: 'SPK presets' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Vendors' })).toBeTruthy();
  });
});
