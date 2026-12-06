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
    expect(cards.slice(0, 3)).toEqual(['SPK presets', 'Modules', 'PM packages']);
    expect(screen.getByRole('link', { name: 'Modules' }).getAttribute('href')).toBe(
      '/settings/modules',
    );
    // TASK-209 (DEC-164, DEC-165 S13): PM packages needs registry.manage too.
    expect(screen.getByRole('link', { name: 'PM packages' }).getAttribute('href')).toBe(
      '/settings/pm-packages',
    );
  });

  it('REQ-REG-008 DEC-151 without registry.manage there is no Modules, SPK presets or PM packages card', () => {
    renderWith(['masterdata.manage']);
    expect(screen.queryByRole('link', { name: 'Modules' })).toBeNull();
    // TASK-208 (DEC-163): SPK presets also needs registry.manage.
    expect(screen.queryByRole('link', { name: 'SPK presets' })).toBeNull();
    // TASK-209 (DEC-165 S13): PM packages also needs registry.manage.
    expect(screen.queryByRole('link', { name: 'PM packages' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Vendors' })).toBeTruthy();
  });
});
