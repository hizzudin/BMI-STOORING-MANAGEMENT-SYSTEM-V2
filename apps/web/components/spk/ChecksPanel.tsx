'use client';

import type { ComposerCheck } from '@bmi/shared';
import { Icon } from '../kit/Icon';

/** TASK-207 (REQ-REG-004): the checks of Create SPK, live; an error row blocks Submit. */
export function ChecksPanel({ checks }: { checks: readonly ComposerCheck[] }) {
  return (
    <section className="card" aria-labelledby="checks-title">
      <h3 id="checks-title">
        <span className="circle-ic">
          <Icon name="check" />
        </span>
        Checks
      </h3>
      <ul className="check-list">
        {checks.map((check) => (
          <li key={check.key} className={`row check-row ${check.level}`}>
            <span className={check.level === 'ok' ? 'circle-ic' : 'circle-ic r'}>
              <Icon name={check.level === 'ok' ? 'check' : 'alert'} />
            </span>
            <span className="grow">{check.sentence}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
