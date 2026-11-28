'use client';

import type { PermissionCode } from '@bmi/shared';
import { createContext, useContext, type ReactNode } from 'react';

const NONE: ReadonlySet<PermissionCode> = new Set();
const CapabilitiesContext = createContext<ReadonlySet<PermissionCode>>(NONE);

/**
 * DEC-93, DEC-151: the effective capability set of GET /me, given to the pages the shell renders, so
 * a page shows an item by the codes the user holds, never by the role name.
 */
export function CapabilitiesProvider({
  capabilities,
  children,
}: {
  capabilities: ReadonlySet<PermissionCode>;
  children: ReactNode;
}) {
  return (
    <CapabilitiesContext.Provider value={capabilities}>{children}</CapabilitiesContext.Provider>
  );
}

/** The signed-in user's capabilities; empty outside the signed-in shell. */
export function useCapabilities(): ReadonlySet<PermissionCode> {
  return useContext(CapabilitiesContext);
}
