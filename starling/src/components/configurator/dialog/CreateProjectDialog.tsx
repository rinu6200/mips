'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { Textarea } from '@/components/ui/Textarea/Textarea';
import { ConfiguratorFormDialog } from './ConfiguratorFormDialog';
import { ConfiguratorDialogInlineError } from './ConfiguratorDialogInlineError';
import type { ConfiguratorProjectColorTag } from '@/types/configurator/configStudio/myProjectsTypes';

export type CreateProjectPayload = {
  title: string;
  description?: string;
  colorTag: ConfiguratorProjectColorTag;
};

interface CreateProjectDialogProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: CreateProjectPayload) => void | Promise<void>;
}

type ColorChoice = ConfiguratorProjectColorTag | null;

// TODO: Reference branding guidelines for color choices
const COLOR_SWATCHES: { value: ColorChoice; label: string; swatchClass: string }[] = [
  { value: null, label: 'Orange (default)', swatchClass: 'bg-brand-primary' },
  { value: 'blue', label: 'Blue', swatchClass: 'bg-sky-500' },
  { value: 'teal', label: 'Teal', swatchClass: 'bg-teal-500' },
  { value: 'violet', label: 'Violet', swatchClass: 'bg-accent-violet' },
  { value: 'rose', label: 'Rose', swatchClass: 'bg-rose-500' },
];

export function CreateProjectDialog({ open, onClose, onCreate }: CreateProjectDialogProps) {
  const [projectName, setProjectName] = useState('');
  const [description, setDescription] = useState('');
  const [colorChoice, setColorChoice] = useState<ColorChoice>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProjectName('');
    setDescription('');
    setColorChoice(null);
    setNameError(null);
    setSubmitError(null);
    setIsSubmitting(false);
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const name = projectName.trim();
    if (!name) {
      setNameError('Project name is required');
      return;
    }
    setNameError(null);
    setSubmitError(null);
    setIsSubmitting(true);

    const colorTag: ConfiguratorProjectColorTag = colorChoice ?? 'orange';
    const desc = description.trim();
    try {
      await onCreate({
        title: name,
        ...(desc ? { description: desc } : {}),
        colorTag,
      });
      onClose();
    } catch (err: any) {
      setSubmitError(err?.message || 'Failed to create project');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ConfiguratorFormDialog
      open={open}
      onClose={onClose}
      title="Create New Project"
      zClassName="z-[120]"
      onSubmit={handleSubmit}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? 'Creating…' : 'Create project'}
          </Button>
        </>
      }
    >
      {submitError ? <ConfiguratorDialogInlineError>{submitError}</ConfiguratorDialogInlineError> : null}
      <Input
        label="Project name"
        required
        value={projectName}
        onChange={(e) => {
          setProjectName(e.target.value);
          if (nameError) setNameError(null);
        }}
        error={nameError ?? undefined}
        placeholder="Enter project name"
      />

      <Textarea
        label="Description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Optional — add a short summary for your team"
        rows={4}
      />

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-foreground">
          Color tag <span className="font-normal text-muted-foreground">(optional)</span>
        </legend>

        <div className="flex flex-wrap gap-3 pt-1">
          {COLOR_SWATCHES.map(({ value, label, swatchClass }) => {
            const selected = value === null ? colorChoice === null : colorChoice === value;
            return (
              <button
                key={value === null ? 'default' : value}
                type="button"
                onClick={() => setColorChoice(value)}
                className="flex flex-col items-center gap-1.5 rounded-lg p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
                aria-pressed={selected}
                aria-label={label}
              >
                <span
                  className={`flex h-9 w-9 rounded-full ${swatchClass} ${
                    selected ? 'ring-2 ring-brand-primary ring-offset-2' : ''
                  }`}
                />
                <span className="max-w-[4.5rem] text-center text-[10px] font-medium leading-tight text-muted-foreground">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
    </ConfiguratorFormDialog>
  );
}
