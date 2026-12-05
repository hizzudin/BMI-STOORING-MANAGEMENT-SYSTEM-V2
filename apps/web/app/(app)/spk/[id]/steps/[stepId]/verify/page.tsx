import { StepVerifyRoute } from '../../../../../../../components/steps/StepVerify';

// TASK-205 (DEC-154): StepVerify; Return on SPKDetail opens it with ?focus=note.
export default async function StepVerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; stepId: string }>;
  searchParams: Promise<{ focus?: string }>;
}) {
  const [{ id, stepId }, { focus }] = await Promise.all([params, searchParams]);
  return (
    <StepVerifyRoute spkId={Number(id)} stepId={Number(stepId)} focusNote={focus === 'note'} />
  );
}
