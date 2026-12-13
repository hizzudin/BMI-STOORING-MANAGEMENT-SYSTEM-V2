import { EditPartPage } from '../../../../../components/inventory/InventoryPages';

// REQ-INV-002, REQ-INV-003: Edit part with its Deactivate dialog (inventory.manage).
export default async function EditPartRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditPartPage id={Number(id)} />;
}
