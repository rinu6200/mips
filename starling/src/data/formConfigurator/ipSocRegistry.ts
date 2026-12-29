import type { FormSchema } from '@/types/configurator/formConfigurator/formSchema';
import type { ConfiguratorIpBadgeVariant } from '@/types/configurator/configuratorIpSoc';
import { BaseConfigExporter } from '@/utils/formConfigurator/exporter';
import type { IpConfigModule, IpSocModule, SocConfigModule } from './ipSocPlugin';
import { I8500_IP } from './I8500';
import { M8500_IP } from './M8500';
import { P8750_IP } from './P8750';
import { S8200_IP } from './S8200';
import { RAVEN_DRIVE_SOC } from './RavenDrive';

/** All IP and SoC plugins, in display order. */
export const CONIGURATOR_PRODUCTS_METADATA = [
  I8500_IP,
  M8500_IP,
  P8750_IP,
  S8200_IP,
  RAVEN_DRIVE_SOC,
] as const satisfies readonly IpSocModule[];

export type IpSocPluginEntry = (typeof CONIGURATOR_PRODUCTS_METADATA)[number];

export const ipSocCatalog = CONIGURATOR_PRODUCTS_METADATA.map(
  ({ formId, ipId, displayName, codeName, badgeVariant }) => ({
    formId,
    ipId,
    displayName,
    codeName,
    badgeVariant,
  })
) as readonly {
  formId: string;
  ipId: string;
  displayName: string;
  codeName: string;
  badgeVariant: ConfiguratorIpBadgeVariant;
}[];

export type ConfiguratorIpSocFormId = (typeof ipSocCatalog)[number]['formId'];

export type FormRegistryEntry = {
  id: string;
  form: FormSchema;
  exporter: BaseConfigExporter;
};

/** IP plugins only: route key → schema + exporter instance. */
export const formRegistry: Record<string, FormRegistryEntry> = Object.fromEntries(
  CONIGURATOR_PRODUCTS_METADATA.filter((module): module is IpConfigModule => module.configuratorType === 'ip').map((module) => [
    module.formId,
    {
      id: module.formId,
      form: module.form,
      exporter: module.createExporter(),
    },
  ])
);
