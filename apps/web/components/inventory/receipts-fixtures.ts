import type {
  GoodsReceipt,
  GoodsReceiptLine,
  GoodsReceiptSaved,
  GoodsReceiptSavedResponse,
  GrCorrection,
  PartListItem,
  PartListResponse,
  StoredFile,
} from '@bmi/shared';
import type { Outcome } from '../../lib/auth-api';

// TASK-303: what the component tests of the Goods Receipt pages share.

export const ok = <T>(data: T): Outcome<T> => ({ ok: true, data });
export const refused = (message: string, status = 409): Outcome<never> => ({
  ok: false,
  status,
  message,
});

export const filterLine: GoodsReceiptLine = {
  id: 11,
  sku: 'FLT-OIL-01',
  partName: 'Oil filter',
  unit: 'pcs',
  quantity: '9.00',
  unitPrice: '85000.0000',
  total: '765000.00',
  expiryDate: null,
  rack: 'A-12',
  partRack: 'A-12',
};
export const oilLine: GoodsReceiptLine = {
  id: 12,
  sku: 'SKU-1029',
  partName: 'Engine oil 15W-40',
  unit: 'L',
  quantity: '60.00',
  unitPrice: '48000.5000',
  total: '2880030.00',
  expiryDate: '2028-06-30',
  rack: null,
  partRack: 'C-02',
};

export const invoice: StoredFile = {
  id: 71,
  profile: 'PDF',
  status: 'Ready',
  rejectReason: null,
  originalName: 'invoice.pdf',
  originalBytes: 10,
  storedBytes: 10,
  width: null,
  height: null,
  pageCount: 1,
  capturedAt: null,
  uploadedAt: '2026-12-13T03:00:00.000Z',
  uploadedBy: { name: 'Andi', role: 'Warehouse_Manager' },
  fileUrl: 'http://files.test/invoice.pdf',
  thumbnailUrl: null,
};

export const corrections: GrCorrection[] = [
  {
    id: 8,
    number: 'GRC-2612130008',
    postedAt: '2026-12-13T02:40:00.000Z',
    sku: 'SKU-1029',
    partName: 'Engine oil 15W-40',
    unit: 'L',
    quantityBefore: '60.00',
    quantityAfter: '60.00',
    priceBefore: '48500.0000',
    priceAfter: '48000.5000',
    reason: 'Invoice was revised',
    byName: 'Andi',
    file: invoice,
  },
  {
    id: 7,
    number: 'GRC-2612130007',
    postedAt: '2026-12-13T02:12:00.000Z',
    sku: 'FLT-OIL-01',
    partName: 'Oil filter',
    unit: 'pcs',
    quantityBefore: '10.00',
    quantityAfter: '9.00',
    priceBefore: '85000.0000',
    priceAfter: '85000.0000',
    reason: 'One filter was broken',
    byName: 'Siti',
    file: null,
  },
];

export const posted: GoodsReceipt = {
  id: 5,
  number: 'GR-2612130118',
  status: 'Posted',
  version: 4,
  receivedDate: '2026-12-11',
  vendor: { id: 3, name: 'PT Sumber Filter', isActive: true },
  poNumber: 'PO-5521',
  invoiceNumber: 'INV-7781',
  total: '3645030.00',
  posted: { at: '2026-12-11T03:12:40.000Z', byName: 'Andi' },
  lines: [filterLine, oilLine],
  corrections,
  allowedActions: ['correct'],
};

export const draft: GoodsReceipt = {
  ...posted,
  id: 6,
  number: 'GR-2612130119',
  status: 'Draft',
  version: 2,
  vendor: null,
  poNumber: null,
  invoiceNumber: null,
  total: '765000.00',
  posted: null,
  lines: [{ ...filterLine, rack: null }],
  corrections: [],
  allowedActions: ['edit', 'post', 'delete'],
};

export const savedAs = (change: Partial<GoodsReceiptSaved> = {}) =>
  ok<GoodsReceiptSavedResponse>({
    receipt: {
      id: 6,
      number: 'GR-2612130119',
      status: 'Draft',
      version: 1,
      allowedActions: ['edit', 'post', 'delete'],
      ...change,
    },
  });

const filterPart: PartListItem = {
  id: 1,
  sku: 'FLT-OIL-01',
  name: 'Oil filter',
  category: 'Filter',
  unit: 'pcs',
  brand: null,
  quantity: '14.00',
  reorderPoint: '5.00',
  averageCost: '85000.0000',
  rack: 'A-12',
  status: 'OK',
  isActive: true,
  version: 1,
};
export const parts: PartListResponse = {
  parts: [
    { ...filterPart, id: 3, sku: 'FLT-AIR-02', name: 'Air filter', rack: null },
    filterPart,
    {
      ...filterPart,
      id: 4,
      sku: 'FLT-OLD-09',
      name: 'Old filter',
      isActive: false,
      status: 'Inactive',
    },
    { ...filterPart, id: 2, sku: 'SKU-1029', name: 'Engine oil 15W-40', unit: 'L', rack: 'C-02' },
  ],
  summary: { active: 3, belowReorder: 0, outOfStock: 0, stockValue: '0' },
  categories: [],
  allowedActions: ['create', 'receive'],
};
