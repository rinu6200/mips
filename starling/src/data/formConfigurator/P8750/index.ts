import { defineIpModule } from '../ipSocPlugin';
import { p8750_form } from './p8750_form';
import { P8750Exporter } from './p8750_exporter';

export const P8750_IP = defineIpModule({
  formId: 'P8750',
  ipId: 'ip6375',
  displayName: 'P8750',
  codeName: 'king_v_1.5',
  badgeVariant: 'pink',
  form: p8750_form,
  Exporter: P8750Exporter,
});
