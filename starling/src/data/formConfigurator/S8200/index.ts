import { defineIpModule } from '../ipSocPlugin';
import { s8200_form } from './s8200_form';
import { S8200Exporter } from './s8200_exporter';

export const S8200_IP = defineIpModule({
  formId: 'S8200',
  ipId: 'ip3878',
  displayName: 'S8200',
  codeName: 'hawk',
  badgeVariant: 'teal',
  form: s8200_form,
  Exporter: S8200Exporter,
});
