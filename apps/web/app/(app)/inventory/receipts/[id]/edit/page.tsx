import { ReceiptFormPage } from '../../../../../../components/inventory/InventoryPages';

// REQ-INV-004, AC-INV-002: the form of a draft; a posted receipt is refused (inventory.manage).
export default async function EditReceiptRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReceiptFormPage id={Number(id)} />;
}
