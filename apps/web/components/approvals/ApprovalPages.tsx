'use client';

import { useMemo } from 'react';
import { approvalsApi } from '../../lib/approvals-api';
import { ApprovalReview } from './ApprovalReview';
import { ApprovalsHistory } from './ApprovalsHistory';
import { ApprovalsInbox } from './ApprovalsInbox';
import { CompletionReview } from './CompletionReview';

const useApi = () => useMemo(() => approvalsApi(), []);

/** The Approvals pages wired to the API of the browser. */
export function ApprovalsInboxPage() {
  return <ApprovalsInbox api={useApi()} />;
}

export function ApprovalsHistoryPage() {
  return <ApprovalsHistory api={useApi()} />;
}

export function ApprovalReviewPage({ id }: { id: number }) {
  return <ApprovalReview api={useApi()} id={id} />;
}

/** DEC-166, DEC-167: CompletionReview; `?focus=reason` focuses the reason field (DEC-167 [S9]). */
export function CompletionReviewPage({ id, focusReason }: { id: number; focusReason?: boolean }) {
  return <CompletionReview api={useApi()} id={id} focusReason={focusReason} />;
}
