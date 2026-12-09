'use client';

import type { ComposerModule } from '@bmi/shared';
import { useState } from 'react';
import { Icon } from '../kit/Icon';
import { ModuleIcon } from '../kit/ModuleIcon';

/** DataTransfer type a palette row carries while dragged onto the step list (REQ-REG-001). */
export const MODULE_DRAG = 'application/x-bmi-module';

/**
 * TASK-207 (REQ-REG-001, REQ-REG-002): the modules the palette offers, in the registry order the
 * server sends. Each row adds a step at the end, or is dragged to a place in the list.
 */
export function ModulePalette({
  modules,
  readOnly,
  onAdd,
}: {
  modules: readonly ComposerModule[];
  readOnly: boolean;
  onAdd: (module: ComposerModule) => void;
}) {
  const [dragged, setDragged] = useState<string | null>(null);
  if (readOnly) return null;
  const offered = modules.filter((module) => module.offered);
  return (
    <section className="card" aria-labelledby="palette-title">
      <h3 id="palette-title">
        <span className="circle-ic">
          <Icon name="plus" />
        </span>
        Modules
      </h3>
      {offered.length === 0 ? (
        <p className="small muted">No module is available.</p>
      ) : (
        <ul className="palette">
          {offered.map((module) => (
            <li
              key={module.code}
              className={
                dragged === module.code ? 'row palette-row is-dragging' : 'row palette-row'
              }
              draggable="true"
              onDragStart={(event) => {
                event.dataTransfer.setData(MODULE_DRAG, module.code);
                event.dataTransfer.effectAllowed = 'copy';
                setDragged(module.code);
              }}
              onDragEnd={() => setDragged(null)}
            >
              <ModuleIcon icon={module.icon} />
              <b className="grow">{module.name}</b>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Add step: ${module.name}`}
                title={`Add step: ${module.name}`}
                onClick={() => onAdd(module)}
              >
                <Icon name="plus" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
