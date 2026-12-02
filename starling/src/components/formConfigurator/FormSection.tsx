"use client";

import QuestionRenderer from "@/components/formConfigurator/QuestionRenderer";
import { SectionSchema } from "@/types/configurator/formConfigurator/sectionSchema";

export default function FormSection({
  section,
  formId,
  readOnly = false,
}: {
  section: SectionSchema;
  formId?: string;
  readOnly?: boolean;
}) {
  return (
    <fieldset disabled={readOnly} className="min-w-0 space-y-6 border-0 p-0 text-sm">
      {section.questions.map((q) => (
        <QuestionRenderer key={q.id} question={q} formId={formId} />
      ))}
    </fieldset>
  );
}
