import { defineIpModule } from '../ipSocPlugin';
import { i8500_form } from './i8500_form';
import { I8500Exporter } from './i8500_exporter';

export const I8500_IP = defineIpModule({
  formId: 'I8500',
  ipId: 'ip8527',
  displayName: 'I8500',
  codeName: 'shogun',
  badgeVariant: 'info',
  form: i8500_form,
  Exporter: I8500Exporter,
});
