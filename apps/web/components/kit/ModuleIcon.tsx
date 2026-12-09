'use client';

import { Icon, isIconName } from './Icon';

/**
 * TASK-211 (DEC-169, DEC-170, S8): the one module icon of the kit. A registry row whose icon is
 * missing or unknown shows the generic grid. `tone` is `info` (petrol, the step cards' default) or
 * `danger` (the alarm-red tint of the step banner, as the artboards show).
 */
export function ModuleIcon({
  icon,
  tone = 'info',
}: {
  icon: string | null;
  tone?: 'info' | 'danger';
}) {
  const missing = !isIconName(icon);
  return (
    <span
      className={tone === 'danger' ? 'circle-ic r' : 'circle-ic'}
      data-testid={missing ? 'module-icon-grid' : 'module-icon'}
      data-icon={missing ? 'grid' : icon}
      aria-hidden="true"
    >
      <Icon name={missing ? 'grid' : icon} />
    </span>
  );
}
