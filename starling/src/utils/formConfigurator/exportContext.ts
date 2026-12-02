import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import type { FormSchema } from '@/types/configurator/formConfigurator/formSchema';
import type { ExportContext } from '@/types/configurator/formConfigurator/exporterSchemas';

export function buildExportContextFromConfiguration(
  configuration: ConfigurationRead,
  formId: string,
  formSchema: FormSchema,
  configName?: string
): ExportContext {
  const ipId = configuration.ipId?.trim();
  if (!ipId) {
    throw new Error('Configuration is missing ipId');
  }
  return {
    ipId,
    formId,
    formSchema,
    projectName: configuration.projectNameSnapshot?.trim() ?? '',
    configName: configName?.trim() || configuration.name,
    logoId: configuration.logoId,
    releaseIpVersion: configuration.releaseIpVersion ?? undefined,
    requestDate: configuration.createdAt,
  };
}

export function buildExportContextForDraft(
  ipId: string,
  formId: string,
  formSchema: FormSchema,
  projectName: string,
  configName: string
): ExportContext {
  return {
    ipId,
    formSchema,
    formId,
    projectName: projectName.trim(),
    configName: configName.trim() || 'Untitled Config',
    releaseIpVersion: 0,
  };
}
