import { defineIpModule } from '../ipSocPlugin';
import { m8500_form } from './m8500_form';
import { M8500Exporter } from './m8500_exporter';

export const M8500_IP = defineIpModule({
  formId: 'M8500',
  ipId: 'ip2401',
  displayName: 'M8500',
  codeName: 'raven',
  badgeVariant: 'violet',
  form: m8500_form,
  Exporter: M8500Exporter,
});
