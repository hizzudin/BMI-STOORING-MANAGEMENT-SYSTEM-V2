'use client';

import { formatRupiah, type GoodsReceiptListResponse } from '@bmi/shared';
import { useEffect, useState } from 'react';
import type { ReceiptsApi } from '../../lib/receipts-api';
import { Pager } from '../kit/Pager';
import { Refusal } from '../kit/SidePanel';
import { useCapabilities } from '../shell/capabilities';
import { InventoryHead } from './InventoryHead';
import { ReceiptPill } from './ReceiptPill';

const SEARCH_PAUSE_MS = 300;
const COLUMNS = 7;

/** REQ-INV-004, DEC-179: every draft and posted receipt, with the corrected totals. */
export function ReceiptList({ api }: { api: Pick<ReceiptsApi, 'list'> }) {
  const [query, setQuery] = useState({ q: '', page: 1, pageSize: 20 });
  const [searchText, setSearchText] = useState('');
  const [data, setData] = useState<GoodsReceiptListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mayManage = useCapabilities().has('inventory.manage');

  useEffect(() => {
    let current = true;
    const { q, ...page } = query;
    void api.list(q ? { q, ...page } : page).then((outcome) => {
      if (!current) return;
      if (outcome.ok) setData(outcome.data);
      setError(outcome.ok ? null : outcome.message);
    });
    return () => {
      current = false;
    };
  }, [api, query]);

  // C-33: the search runs once typing pauses.
  useEffect(() => {
    const q = searchText.trim();
    const timer = setTimeout(
      () => setQuery((now) => (now.q === q ? now : { ...now, q, page: 1 })),
      SEARCH_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [searchText]);

  const label = 'Search GR, vendor, PO, invoice';
  return (
    <>
      <InventoryHead
        tab="receipts"
        addPart={mayManage}
        receive={data?.allowedActions.includes('create') ?? false}
        search={
          <input
            type="search"
            className="input search head-search"
            placeholder={label}
            aria-label={label}
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        }
      />
      <Refusal message={error} />
      {!data && !error && <p className="muted">Loading…</p>}
      {data && (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>GR</th>
                  <th>Vendor</th>
                  <th>PO number</th>
                  <th className="num">Lines</th>
                  <th className="num">Total</th>
                  <th>Status</th>
                  <th>Posted</th>
                </tr>
              </thead>
              <tbody>
                {data.receipts.map((receipt) => (
                  <Row key={receipt.id} receipt={receipt} />
                ))}
                {data.receipts.length === 0 && (
                  <tr>
                    <td colSpan={COLUMNS} className="muted">
                      {query.q ? 'No Goods Receipt matches.' : 'No Goods Receipts yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager
            pagination={data.pagination}
            onPage={(page) => setQuery((now) => ({ ...now, page }))}
            onPageSize={(pageSize) => setQuery((now) => ({ ...now, pageSize, page: 1 }))}
          />
        </>
      )}
    </>
  );
}

/** A draft opens its form and a posted receipt its detail. */
function Row({ receipt }: { receipt: GoodsReceiptListResponse['receipts'][number] }) {
  const page = `/inventory/receipts/${receipt.id}`;
  return (
    <tr>
      <td>
        <a className="b" href={receipt.status === 'Draft' ? `${page}/edit` : page}>
          {receipt.number}
        </a>
      </td>
      <td>{receipt.vendorName ?? '—'}</td>
      <td>{receipt.poNumber ?? '—'}</td>
      <td className="num">{receipt.lineCount}</td>
      <td className="num">{formatRupiah(receipt.total)}</td>
      <td>
        <ReceiptPill status={receipt.status} />
      </td>
      <td>{receipt.postedDate ?? '—'}</td>
    </tr>
  );
}
