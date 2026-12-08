import { CompletionReviewPage } from '../../../../../../components/approvals/ApprovalPages';

// DEC-166, DEC-167: CompletionReview of an SPK's completion; `?focus=reason` focuses the reason.
export default async function CompletionReviewRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ focus?: string }>;
}) {
  const { id } = await params;
  const { focus } = await searchParams;
  return <CompletionReviewPage id={Number(id)} focusReason={focus === 'reason'} />;
}
