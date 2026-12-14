import type { ReactNode } from 'react';
import { Icon, type IconName } from '../kit/Icon';

export interface Figure {
  icon: IconName;
  label: string;
  value: ReactNode;
  /** The colour of the icon: `a` warns, `r` is a problem. */
  tone?: 'a' | 'r';
}

/** A row of figure cards above a table, as on the Inventory artboards. */
export function Figures({ figures, columns }: { figures: readonly Figure[]; columns: 4 | 5 }) {
  return (
    <dl className={`grid g${columns} metrics`}>
      {figures.map(({ icon, tone = '', label, value }) => (
        <div key={label} className="card metric">
          <span className={`dot ${tone}`}>
            <Icon name={icon} size={20} />
          </span>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
