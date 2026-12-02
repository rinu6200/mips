import { defineIpModule } from '../ipSocPlugin';
import { ip3878_form } from './ip3878_form';
import { Ip3878Exporter } from './ip3878_exporter';

export const HAWK_IP = defineIpModule({
  formId: 'ip3878',
  ipId: 'ip3878',
  displayName: 'S8200',
  codeName: 'hawk',
  badgeVariant: 'teal',
  form: ip3878_form,
  Exporter: Ip3878Exporter,
});
