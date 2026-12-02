'use client';

import { useEffect, useMemo } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import ReviewPage from '@/components/formConfigurator/ReviewPage';
import FormSection from '@/components/formConfigurator/FormSection';
import { Button } from '@/components/ui/Button/Button';
import { formRegistry } from '@/utils/configurator/ipSocLookup';
import type { SectionSchema } from '@/types/configurator/formConfigurator/sectionSchema';
import type { FrontEndEdaTool } from '@/types/configurator/formConfigurator/exporterSchemas';
import { FRONT_END_EDA_TOOL_OPTIONS } from '@/types/configurator/formConfigurator/exporterSchemas';

const TOOLING_SECTION: SectionSchema = {
  id: 'tooling',
  title: 'Tooling',
  questions: [
    {
      id: 'frontEndEdaTool',
      label: 'Front-end EDA tool',
      type: 'radio',
      options: [...FRONT_END_EDA_TOOL_OPTIONS],
      defaultValue: 'Synopsys',
      validation: { required: 'Select a front-end EDA tool' },
    },
  ],
};

function buildFormDefaults(sections: SectionSchema[]): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  for (const sec of sections) {
    for (const q of sec.questions ?? []) {
      if (q.defaultValue !== undefined) defaults[q.id] = q.defaultValue;
    }
  }
  return defaults;
}

type DvConfigReviewPanelProps = {
  formId: string;
  configValues: Record<string, unknown>;
  onEditSection?: (sectionIndex: number) => void;
  onSubmit: (frontEndEdaTool: FrontEndEdaTool) => void;
  submitting?: boolean;
  readOnly?: boolean;
};

function DvConfigReviewForm({
  formId,
  configValues,
  onEditSection,
  onSubmit,
  submitting = false,
  readOnly = false,
}: DvConfigReviewPanelProps) {
  const entry = formRegistry[formId];
  const sections = entry.form.sections;

  const defaultValues = useMemo(
    () => ({
      ...buildFormDefaults(sections),
      ...configValues,
      frontEndEdaTool: 'Synopsys' as FrontEndEdaTool,
    }),
    [sections, configValues]
  );

  const methods = useForm({
    mode: 'onBlur',
    defaultValues,
  });

  useEffect(() => {
    methods.reset(defaultValues);
  }, [defaultValues, methods]);

  return (
    <FormProvider {...methods}>
      <div className="flex flex-col gap-6">
        <ReviewPage sections={sections} onEditSection={onEditSection} />

        {readOnly ? null : (
          <div className="space-y-6 border-t border-border pt-6">
            <div className="rounded-2xl border border-brand-primary bg-card shadow-md ring-2 ring-brand-primary/30 transition-all duration-300 hover:shadow-xl">
              <div className="rounded-t-2xl bg-brand-primary/5 px-4 py-3">
                <h3 className="text-lg font-semibold text-foreground">{TOOLING_SECTION.title}</h3>
              </div>
              <div className="px-4 pb-4">
                <FormSection section={TOOLING_SECTION} />
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                onClick={() => onSubmit(methods.getValues('frontEndEdaTool'))}
                isLoading={submitting}
                disabled={submitting}
              >
                Submit
              </Button>
            </div>
          </div>
        )}
      </div>
    </FormProvider>
  );
}

export function DvConfigReviewPanel({
  formId,
  configValues,
  onEditSection,
  onSubmit,
  submitting = false,
  readOnly = false,
}: DvConfigReviewPanelProps) {
  return (
    <DvConfigReviewForm
      formId={formId}
      configValues={configValues}
      onEditSection={onEditSection}
      onSubmit={onSubmit}
      submitting={submitting}
      readOnly={readOnly}
    />
  );
}
