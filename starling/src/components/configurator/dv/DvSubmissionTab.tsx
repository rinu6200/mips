'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ConfiguratorPanelSkeleton } from '@/components/configurator/ConfiguratorSkeleton';
import SuccessDialog from '@/components/formConfigurator/SuccessDialog';
import { DvConfigReviewPanel } from '@/components/configurator/dv/DvConfigReviewPanel';
import {
  DvDeliveryInformation,
  formatDvRequestDate,
} from '@/components/configurator/dv/DvDeliveryInformation';
import {
  formRegistry,
  hasFormConfiguratorModule,
  getIpSocDisplayNameFromIpId,
} from '@/utils/configurator/ipSocLookup';
import { buildExportContextFromConfiguration } from '@/utils/formConfigurator/exportContext';
import { readConfiguratorProjectTitleFromSession } from '@/utils/configurator/projectSession';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import type { FrontEndEdaTool } from '@/types/configurator/formConfigurator/exporterSchemas';

const VALIDATION_ERROR =
  'Fix validation errors in the IP Config Editor before submitting for DV review.';

type DvSubmissionTabProps = {
  ipId: string;
  formId: string;
  studioConfiguration: ConfigurationRead;
  isActive: boolean;
  onEditConfigSection?: (sectionIndex: number) => void;
};

export function DvSubmissionTab({
  ipId,
  formId,
  studioConfiguration,
  isActive,
  onEditConfigSection,
}: DvSubmissionTabProps) {
  const { runPersistPrepare, config: headerConfig } = useConfiguratorHeader();
  const [configValues, setConfigValues] = useState<Record<string, unknown> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [successDialogOpen, setSuccessDialogOpen] = useState(false);
  const [requestDate] = useState(() => formatDvRequestDate(new Date()));

  const deliveryInfo = useMemo(
    () => ({
      logoName: studioConfiguration.logoId?.trim() || headerConfig.logoId?.trim() || '',
      projectName:
        studioConfiguration.projectNameSnapshot?.trim() ||
        readConfiguratorProjectTitleFromSession(studioConfiguration.projectId)?.trim() ||
        '',
      configName: headerConfig.title.trim() || studioConfiguration.name.trim() || '',
      requestDate,
      ip:
        studioConfiguration.ipDisplayName?.trim() ||
        getIpSocDisplayNameFromIpId(ipId).trim() ||
        '',
    }),
    [studioConfiguration, headerConfig.logoId, headerConfig.title, ipId, requestDate]
  );

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setLoadError(null);

    const prep = await runPersistPrepare();
    setLoading(false);

    if (!prep.ok) {
      setConfigValues(null);
      setLoadError(VALIDATION_ERROR);
      return;
    }

    if (!prep.configData || Object.keys(prep.configData).length === 0) {
      setConfigValues(null);
      setLoadError('No configuration data is available. Complete the IP config form first.');
      return;
    }

    setConfigValues(prep.formValues ?? prep.configData);
  }, [runPersistPrepare]);

  useEffect(() => {
    if (!isActive) return;
    void loadConfig();
  }, [isActive, loadConfig]);

  const handleSubmit = useCallback(async (frontEndEdaTool: FrontEndEdaTool) => {
    if (!configValues) return;

    setSubmitting(true);
    try {
      const prep = await runPersistPrepare();
      if (!prep.ok || !prep.formValues) {
        setLoadError(VALIDATION_ERROR);
        return;
      }

      const entry = formRegistry[formId];
      const exportContext = buildExportContextFromConfiguration(
        studioConfiguration,
        formId,
        entry.form
      );
      exportContext.frontEndEdaTool = frontEndEdaTool;
      exportContext.requestDate = requestDate;
      const dvObject = entry.exporter.buildDesignVerificationObject(
        prep.formValues,
        exportContext
      );
      console.log('Design verification object:', dvObject);

      setSuccessDialogOpen(true);
    } finally {
      setSubmitting(false);
    }
  }, [configValues, studioConfiguration, formId, runPersistPrepare, requestDate]);

  if (!isActive) return null;

  const canReview = hasFormConfiguratorModule(formId);

  const dvHeader = (
    <div className="min-w-0 space-y-1">
      <h2 className="text-base font-semibold text-foreground">DV Submission</h2>
      <p className="text-sm text-muted-foreground">
        Review your configuration, then submit it for design verification. Your DV results will be
        packaged as an IP deliverable. Track status and access the deliverable from the IP
        Deliverables table on the configurator home page or in your project.
      </p>
    </div>
  );

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-12 gap-8 transition-all">
        <aside className="hidden md:block md:col-span-1 lg:col-span-3">
          <div className="sticky top-6 flex flex-col items-start text-left">{dvHeader}</div>
        </aside>

        <main className="col-span-1 md:col-span-2 lg:col-span-5">
          <div className="mb-6 md:hidden">{dvHeader}</div>

          <div className="space-y-4">
            <DvDeliveryInformation {...deliveryInfo} />

            {loadError ? (
              <p className="text-sm text-destructive" role="alert">
                {loadError}
              </p>
            ) : null}

            {loading ? (
              <ConfiguratorPanelSkeleton className="py-10" label="Loading configuration" />
            ) : null}

            {!loading && configValues && canReview ? (
              <DvConfigReviewPanel
                formId={formId}
                configValues={configValues}
                onEditSection={onEditConfigSection}
                onSubmit={(tool) => void handleSubmit(tool)}
                submitting={submitting}
                readOnly={!onEditConfigSection}
              />
            ) : null}

            {!loading && !canReview ? (
              <p className="text-sm text-muted-foreground">
                Configuration preview is not available for this IP.
              </p>
            ) : null}
          </div>
        </main>

        <aside className="hidden min-w-0 lg:block lg:col-span-4" aria-hidden />
      </div>

      <SuccessDialog
        open={successDialogOpen}
        formName={getIpSocDisplayNameFromIpId(ipId)}
        onClose={() => setSuccessDialogOpen(false)}
      />
    </>
  );
}
