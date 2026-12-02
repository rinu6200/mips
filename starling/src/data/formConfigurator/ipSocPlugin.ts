import type { FormSchema } from '@/types/configurator/formConfigurator/formSchema';
import type { ConfiguratorIpBadgeVariant } from '@/types/configurator/configuratorIpSoc';
import { BaseConfigExporter } from '@/utils/formConfigurator/exporter';

export type ConfigProductMetadata = {
  formId: string;
  ipId: string;
  displayName: string;
  /** Internal value for DV + general code readability */
  codeName: string;
  badgeVariant: ConfiguratorIpBadgeVariant;
};

/** IP plugin — form configurator with schema + exporter. */
export type IpConfigModule = ConfigProductMetadata & {
  configuratorType: 'ip';
  form: FormSchema;
  createExporter: () => BaseConfigExporter;
};

/** SoC plugin — catalog entry only (e.g. visual configurator). */
export type SocConfigModule = ConfigProductMetadata & { configuratorType: 'soc' };

export type IpSocModule = IpConfigModule | SocConfigModule;

type IpConfigModuleInput = ConfigProductMetadata & {
  form: FormSchema;
  Exporter: new () => BaseConfigExporter;
};

export function defineIpModule(entry: IpConfigModuleInput): IpConfigModule {
  const { Exporter, form, ...meta } = entry;
  return {
    configuratorType: 'ip',
    ...meta,
    form,
    createExporter: () => new Exporter(),
  };
}

export function defineSocModule(entry: ConfigProductMetadata): SocConfigModule {
  return { configuratorType: 'soc', ...entry };
}
