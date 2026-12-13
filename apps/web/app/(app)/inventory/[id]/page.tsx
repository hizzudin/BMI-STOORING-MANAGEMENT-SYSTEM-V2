import { PartDetailPage } from '../../../../components/inventory/InventoryPages';

// REQ-INV-001: one part with the SPKs that used it (inventory.manage).
export default async function PartRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PartDetailPage id={Number(id)} />;
}
