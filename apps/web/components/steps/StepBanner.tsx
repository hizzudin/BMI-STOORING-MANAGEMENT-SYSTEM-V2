import type { AsgStatus } from '@bmi/shared';
import type { ReactNode } from 'react';
import { ModuleIcon } from '../kit/ModuleIcon';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { DISPLAY_TONES, displayStatusOf, displayStatusText } from '../spk/step-card-times';

/**
 * TASK-211 (REQ-ENG-008, DEC-169, DEC-170, 7.5 StepBanner): the one banner of every step screen.
 * SPK number, plate, "Step n of N", the module, its status (Returned only on an Open step after a
 * Return) and its registry icon; the hint is the screen's, the Returned and Paused notes stay above
 * it, and a Locked step's actions carry Back to SPK.
 */
export function StepBanner({
  spkNumber,
  licensePlate,
  sequenceNo,
  stepCount,
  moduleName,
  status,
  returned,
  moduleIcon,
  hint,
  actions,
}: {
  spkNumber: string;
  licensePlate: string;
  sequenceNo: number;
  stepCount: number;
  moduleName: string;
  status: AsgStatus;
  returned: boolean;
  moduleIcon: string | null;
  hint?: ReactNode;
  actions?: ReactNode;
}) {
  const display = displayStatusOf({ status, returned });
  return (
    <>
      <PageHead
        crumb={`${spkNumber} · ${licensePlate} · Step ${sequenceNo} of ${stepCount}`}
        title={moduleName}
        status={<StatusPill tone={DISPLAY_TONES[display]}>{displayStatusText(display)}</StatusPill>}
        actions={
          <>
            <ModuleIcon icon={moduleIcon} tone="danger" />
            {actions}
          </>
        }
      />
      {hint && <p className="muted subline">{hint}</p>}
    </>
  );
}
