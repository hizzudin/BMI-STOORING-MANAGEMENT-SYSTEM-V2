import { StockCardRoutePage } from '../../../../components/inventory/InventoryPages';

// REQ-INV-007, REQ-INV-008: the Stock card tab of Inventory (inventory.manage); ?part= names the part.
export default async function StockCardRoute({
  searchParams,
}: {
  searchParams: Promise<{ part?: string }>;
}) {
  const { part } = await searchParams;
  return <StockCardRoutePage partId={part === undefined ? null : Number(part)} />;
}
