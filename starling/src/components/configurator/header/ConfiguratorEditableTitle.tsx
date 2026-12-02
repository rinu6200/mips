'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';
import { UNTITLED_CONFIG_NAME } from './ConfiguratorHeaderContext';

interface ConfiguratorEditableTitleProps {
  value: string;
  onCommit: (next: string) => void;
  /** Rendered after the pencil (e.g. project config browser control). */
  trailingAction?: ReactNode;
}

export function ConfiguratorEditableTitle({
  value,
  onCommit,
  trailingAction,
}: ConfiguratorEditableTitleProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const ignoreBlurRef = useRef(false);

  useEffect(() => {
    if (!editing) {
      setDraft(value);
    }
  }, [value, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    const next = draft.trim() || UNTITLED_CONFIG_NAME;
    const current = value.trim() || UNTITLED_CONFIG_NAME;
    setEditing(false);
    if (next === current) return;
    onCommit(next);
  };

  const cancel = () => {
    setDraft(value);
    setEditing(false);
  };

  const startEditing = () => {
    ignoreBlurRef.current = true;
    setDraft(value);
    setEditing(true);
    requestAnimationFrame(() => {
      ignoreBlurRef.current = false;
    });
  };

  const titleTypography =
    'bg-transparent text-left text-xl font-bold leading-[30px] text-foreground';

  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-3">
      {editing ? (
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (ignoreBlurRef.current) return;
            commit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
          }}
          className={`${titleTypography} min-w-0 w-full max-w-full rounded-md bg-card px-1 py-0.5 outline-none ring-2 ring-brand-primary/40 ring-offset-2`}
          aria-label="Configuration name"
        />
      ) : (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={startEditing}
          className={cn(
            'group inline-flex w-fit max-w-full min-w-0 cursor-text items-center gap-2 rounded-md bg-transparent p-0 text-left',
            'ring-2 ring-transparent transition-[padding,box-shadow,color] duration-150',
            'hover:py-1 hover:pl-1 hover:pr-2 hover:ring-brand-primary',
            'focus-visible:py-1 focus-visible:pl-1 focus-visible:pr-2 focus-visible:ring-brand-primary',
          )}
          aria-label="Edit configuration name"
        >
          <span className={`${titleTypography} min-w-0`}>
            {value || UNTITLED_CONFIG_NAME}
          </span>
          <Pencil
            className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-brand-primary"
            aria-hidden
          />
        </button>
      )}
      {trailingAction ? <span className="inline-flex shrink-0 items-center">{trailingAction}</span> : null}
    </span>
  );
}
