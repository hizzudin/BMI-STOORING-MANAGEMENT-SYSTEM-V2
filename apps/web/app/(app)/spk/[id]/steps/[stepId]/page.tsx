import { StepPageRoute } from '../../../../../../components/steps/StepPage';

// DEC-152: the shared step page; each module task puts its form on it later.
export default async function StepRoute({
  params,
}: {
  params: Promise<{ id: string; stepId: string }>;
}) {
  const { id, stepId } = await params;
  return <StepPageRoute spkId={Number(id)} stepId={Number(stepId)} />;
}
