import { ReceiptDetailPage } from '../../../../../components/inventory/InventoryPages';

// REQ-INV-004, REQ-INV-005: a posted Goods Receipt with its corrections (inventory.manage).
export default async function ReceiptRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReceiptDetailPage id={Number(id)} />;
}
