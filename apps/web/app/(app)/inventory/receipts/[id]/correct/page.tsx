import { ReceiptCorrectionPage } from '../../../../../../components/inventory/InventoryPages';

// REQ-INV-005: GR correction of a posted receipt (inventory.manage).
export default async function CorrectReceiptRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReceiptCorrectionPage id={Number(id)} />;
}
