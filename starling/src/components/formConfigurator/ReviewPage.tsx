"use client";

import * as React from "react";
import { useFormContext } from "react-hook-form";
import { evaluateShowIf } from "@/utils/formConfigurator/formLogic";

import { Disclosure, DisclosureButton, DisclosurePanel } from "@headlessui/react";
import { ChevronDownIcon, InformationCircleIcon } from "@heroicons/react/24/outline";

import { Tooltip } from "@/components/ui/Tooltip/Tooltip";
import { SectionSchema } from "@/types/configurator/formConfigurator/sectionSchema";


type ReviewQuestion = {
  id: string;
  label: string;
  infoText?: string;
  showIf?: unknown;
};

type ReviewSection = {
  id: string | number;
  title: string;
  showIf?: unknown;
  questions: ReviewQuestion[];
};

const DEFAULT_SECTION_TITLE_CLASS = "text-lg font-semibold text-foreground";

function formatReviewValue(
  value: unknown,
  prefix?: string,
  suffix?: string
): string {
  if (value == null || value === "") return "—";
  return `${prefix ?? ""}${value}${suffix ?? ""}`;
}

type ReviewPageProps = {
  sections: SectionSchema[];
  onEditSection?: (index: number) => void;
  sectionTitleClassName?: string;
};

type SectionDisclosureButtonProps = {
  title: string;
  open: boolean;
  sectionIndex: number;
  onEditSection?: (index: number) => void;
  titleClassName: string;
};

function TruncatedSectionTitle({
  title,
  className,
}: {
  title: string;
  className: string;
}) {
  const ref = React.useRef<HTMLHeadingElement>(null);
  const [isTruncated, setIsTruncated] = React.useState(false);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const checkTruncation = () => {
      setIsTruncated(el.scrollWidth > el.clientWidth);
    };

    checkTruncation();

    const observer = new ResizeObserver(checkTruncation);
    observer.observe(el);
    return () => observer.disconnect();
  }, [title]);

  return (
    <div
      className="flex min-w-0 flex-1 self-stretch items-center"
      title={isTruncated ? title : undefined}
    >
      <h3 ref={ref} className={`w-full truncate ${className}`}>
        {title}
      </h3>
    </div>
  );
}

function SectionDisclosureButton({
  title,
  open,
  sectionIndex,
  onEditSection,
  titleClassName,
}: SectionDisclosureButtonProps) {
  return (
    <DisclosureButton className="flex w-full min-w-0 items-center justify-between gap-3 px-4 py-3 text-left">
      <TruncatedSectionTitle title={title} className={titleClassName} />
      <div className="flex shrink-0 items-center gap-3">
        {onEditSection ? (
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              onEditSection(sectionIndex);
            }}
            className="cursor-pointer select-none rounded-md border border-brand-primary px-3 py-1 text-sm text-brand-primary hover:bg-brand-primary/10"
          >
            Edit
          </span>
        ) : null}
        <ChevronDownIcon
          className={`h-5 w-5 shrink-0 text-muted-foreground transform transition-transform ${open ? "rotate-180" : ""}`}
        />
      </div>
    </DisclosureButton>
  );
}

export default function ReviewPage({
  sections,
  onEditSection,
  sectionTitleClassName = DEFAULT_SECTION_TITLE_CLASS,
}: ReviewPageProps) {
  const { getValues } = useFormContext();
  const values = getValues() as Record<string, unknown>;

  const visibleSections = sections
    .map((section, idx) => ({ section, idx }))
    .filter(({ section }) => evaluateShowIf(section.showIf, values));

  return (
    <div className="min-w-0 w-full space-y-4">

      {visibleSections.map(({ section, idx }) => (
        <Disclosure key={section.id} defaultOpen>
          {({ open }) => (
            <div className="bg-card border border-border rounded-2xl shadow-md hover:shadow-xl transition-all duration-300 ring-1 ring-black/5 dark:ring-white/10">
              <SectionDisclosureButton
                title={section.title}
                open={open}
                sectionIndex={idx}
                onEditSection={onEditSection}
                titleClassName={sectionTitleClassName}
              />

              <DisclosurePanel className="px-4 pb-4">
                {section.questions
                  .filter((q) => evaluateShowIf(q.showIf, values))
                  .map((q) => (
                    <div key={q.id} className="flex justify-between border-b border-border py-2 text-sm last:border-b-0">
                      <span className="font-medium text-foreground flex items-center gap-1.5">
                        {q.label}
                        {q.infoText && (
                          <Tooltip
                            content={<div className="space-y-2 py-0.5">{q.infoText}</div>}
                            position="bottom"
                            wrapperClassName="inline-flex shrink-0"
                            className="!min-w-48 !max-w-xs !whitespace-normal text-left font-medium normal-case"
                          >
                            <button
                              type="button"
                              className="rounded-full p-0 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                              aria-label={`More information about ${q.label}`}
                            >
                              <InformationCircleIcon className="h-4 w-4" aria-hidden />
                            </button>
                          </Tooltip>
                        )} 
                      </span>
                      <span className="text-muted-foreground">{formatReviewValue(values[q.id], q.prefix, q.suffix)}</span>
                    </div>
                  ))}
              </DisclosurePanel>
            </div>
          )}
        </Disclosure>
      ))}
    </div>
  );
}