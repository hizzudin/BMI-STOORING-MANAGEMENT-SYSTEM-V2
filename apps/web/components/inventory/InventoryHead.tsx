'use client';

import type { ReactNode } from 'react';
import { Icon } from '../kit/Icon';
import { PageHead } from '../shell/AppShell';

const TABS = [
  { key: 'stock', label: 'Stock', href: '/inventory' },
  { key: 'receipts', label: 'Goods Receipts', href: '/inventory/receipts' },
  { key: 'card', label: 'Stock card', href: '/inventory/stock-card' },
] as const;

/**
 * The head and the tabs of Inventory; each tab opens its own page (C-06). DEC-178 (1): the Tyres
 * switch and the tab Stock opname come with their tasks.
 */
export function InventoryHead({
  tab,
  search,
  addPart,
  receive,
}: {
  tab: (typeof TABS)[number]['key'];
  search?: ReactNode;
  addPart: boolean;
  receive: boolean;
}) {
  return (
    <>
      <PageHead
        title="Inventory"
        actions={
          <>
            {search}
            {addPart && (
              <a className="btn btn-secondary" href="/inventory/new">
                <Icon name="plus" size={16} />
                Add part
              </a>
            )}
            {receive && (
              <a className="btn btn-primary" href="/inventory/receipts/new">
                <Icon name="plus" size={16} />
                Goods Receipt
              </a>
            )}
          </>
        }
      />
      <nav className="tabs" aria-label="Inventory">
        {TABS.map(({ key, label, href }) => (
          <a
            key={key}
            className={key === tab ? 'tab on' : 'tab'}
            href={href}
            aria-current={key === tab ? 'page' : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
    </>
  );
}
