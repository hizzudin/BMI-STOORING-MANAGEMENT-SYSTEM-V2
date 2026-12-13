'use client';

import { useRef, useState } from 'react';
import type { UploadItem, UserState } from '../../lib/uploads/upload-queue';
import { useUploadQueue } from '../files/UploadProvider';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';

const TITLE = 'Corrected invoice (optional)';
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/heic,image/heif,.heic,.heif';

/** REQ-FUP-007: the three states in words; never sizes or steps. */
const STATE_WORDS: Record<UserState, string> = {
  progress: 'In progress',
  done: 'Done',
  attention: 'Needs attention',
};

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

/**
 * DEC-179 (10): one file, a picture as Document or a PDF as PDF. FileDrop is one profile with many
 * files, so this slot feeds the same queue itself.
 */
export function InvoiceFile({
  slot,
  item,
  onChange,
}: {
  slot: string;
  item: UploadItem | undefined;
  onChange: () => void;
}) {
  const queue = useUploadQueue();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const add = (files: FileList | null) => {
    const [file, ...more] = Array.from(files ?? []);
    if (!file) return;
    if (more.length > 0) return setProblem('Add one photo or one PDF.');
    setProblem(null);
    if (item) queue.remove(item.localId);
    queue.add(slot, isPdf(file) ? 'PDF' : 'Document', [file]);
    onChange();
  };

  return (
    <section className="card white">
      <h2>
        <span className="circle-ic">
          <Icon name="documents" size={18} />
        </span>
        {TITLE}
      </h2>
      {item && (
        <div className="kv-row invoice-file">
          <div>
            {item.name}
            <div className="small muted" role="status">
              {STATE_WORDS[item.state]}
            </div>
            {item.message && <p className="field-problem">{item.message}</p>}
          </div>
          <span className="grow" />
          {item.state === 'attention' && item.retryable && (
            <Button onClick={() => queue.retry(item.localId)}>Retry</Button>
          )}
          <Button
            onClick={() => {
              queue.remove(item.localId);
              onChange();
            }}
          >
            Remove
          </Button>
        </div>
      )}
      {problem && <p className="field-problem">{problem}</p>}
      <button
        type="button"
        className="drop"
        onClick={() => input.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          add(event.dataTransfer.files);
        }}
      >
        <Icon name="upload" /> Drop one photo or PDF, or choose a file
      </button>
      <input
        ref={input}
        type="file"
        hidden
        accept={ACCEPT}
        aria-label={TITLE}
        onChange={(event) => {
          add(event.target.files);
          event.target.value = '';
        }}
      />
    </section>
  );
}
