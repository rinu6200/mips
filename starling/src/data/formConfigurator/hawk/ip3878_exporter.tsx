import { BaseConfigExporter } from "@/utils/formConfigurator/exporter";
import { ExportContext } from "@/types/configurator/formConfigurator/exporterSchemas";
// define a tighter type later
export type Ip3878FormData = any;

export class Ip3878Exporter extends BaseConfigExporter<Ip3878FormData> {
  finalizeConfig(formData: Ip3878FormData, ctx: ExportContext) {
    const nested = this.buildDvConfiguration(formData, ctx);
    return Object.assign({}, ...Object.values(nested));
  }

  buildDvConfiguration(formData: Ip3878FormData, _ctx: ExportContext): Record<string, unknown> {
    return {
      ClusterOptions: {
        num_cores_per_cluster: formData.num_cores_per_cluster,
        chi: formData.chi,
        mem_width: formData.vlen_width/2, //TODO: Spreadsheet says vlen_size/2, is that different?
      },

      L2L3CacheOptions: {
        l2_cache_size: formData.l2_cache_size,
        l3_cache_size: formData.l3_cache_size,
      },

      CoreOptions: {
        num_harts: 2,
        l1_icache_size: formData.l1_icache_size,
        l1_dcache_size: formData.l1_dcache_size, 
      },

      vector_matrix_config_options: {
        vlen_width: formData.vlen_width,
        matrix_size: formData.matrix_size,
        dlen_width: formData.vlen_width/2, //TODO: Spreadsheet says vlen_size/2, is that different?
      },
    };
  }
}
