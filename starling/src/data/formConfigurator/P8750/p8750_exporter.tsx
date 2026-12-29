import { BaseConfigExporter, optionForExportCode } from "@/utils/formConfigurator/exporter";
import { ExportContext } from "@/types/configurator/formConfigurator/exporterSchemas";
// define a tighter type later
export type P8750FormData = any;

const iocuSizeMap: Record<string, { num_reads: number; num_writes: number; sdb_ids: number }> = {
  '0': {num_reads: 0, num_writes: 0, sdb_ids: 0},
  'S': {num_reads: 4, num_writes: 4, sdb_ids: 4},
  'M': {num_reads: 8, num_writes: 8, sdb_ids: 8},
  'L': {num_reads: 16, num_writes: 12, sdb_ids: 16},
  'XL': {num_reads: 32, num_writes: 24, sdb_ids: 32},
};

const truMemMap: Record<string, number> = {
  "0": 0,
  "16": 6,
  "32": 7,
  "64": 8,
};

export class P8750Exporter extends BaseConfigExporter<P8750FormData> {
  decodePersistedValue(questionId: string, value: unknown): unknown {
    if (questionId !== "tru_mem") return value;
    return optionForExportCode(truMemMap, value);
  }

  protected sectionKeyMap = {
    core_options: ["P8750Configuration.CoreOptions"],
    iocu_options: ["P8750Configuration.IOCUOptions"],
  };

  finalizeConfig(formData: P8750FormData, ctx: ExportContext) {
    const nested = this.buildDvConfiguration(formData, ctx);
    return Object.assign({}, ...Object.values(nested));
  }

  buildDvConfiguration(formData: P8750FormData, _ctx: ExportContext): Record<string, unknown> {
    return {
      CMOptions: {
        num_clusters: 4,
        num_cores: formData.num_cores,
        num_iocus: formData.num_iocus,
        ace: formData.ace,
        mem_width: formData.mem_width,
        c_mem_ext_clk_en: "No",
        regtc_impl: formData.regtc_impl,
        num_aux: formData.num_aux,
        aux0_data_width: formData.aux0_data_width,
        aux1_data_width: formData.aux1_data_width,
        aux2_data_width: formData.aux2_data_width,
        aux3_data_width: formData.aux3_data_width,
        num_relay_stages_cm_mcp_core: 2, //TODO:king v form has 0, requires calc?
        num_pipes: 1, //king v form has 2
        ugcr: formData.ugcr,
      },
      L2CacheOptions: {
        l2_cache_size: formData.l2_cache_size,
        l2_pref: "Yes",
        l2_mem_sdb_override: 48,
        l2_pfu_sdb_override: 48,
        l2_num_intv_override: 16, //TODO: look at this
        l2_missq_override: 96, 
      },
      CoreOptions: {
        l1_icache_size: formData.l1_icache_size,
        l1_dcache_size: formData.l1_dcache_size, //Need dynamic compute. role based options
        num_harts: formData.num_harts,
        fpu_present: "Yes", 
        core_grad_slots: 2,
      },
      IOCUOptions: {
        iocu_size: formData.iocu_size, //Q: Lower case?
        iocu_num_reads: iocuSizeMap[formData.iocu_size]?.num_reads ?? 0,
        iocu_num_writes: iocuSizeMap[formData.iocu_size]?.num_writes ?? 0,
        iocu_sdb_ids: iocuSizeMap[formData.iocu_size]?.sdb_ids ?? 0,
        iocu_user_width: 8,
        // iocu_user_width: Number(formData.iocu_user_width) || 0, //Hiding this field from UI for now
      },
      ProtectionOptions: {
        icache_ecc: "Yes",
        dcache_ecc: "Yes",
        axi_addr_parity: formData.axi_addr_parity,
        axi_data_parity: formData.axi_data_parity,
        reg_parity: formData.reg_parity,
        timeout_fault: "Yes",
      },
      InterruptOptions: {
        //FIXME: Requires calc, talk to Greg about this
        num_irqs: formData.num_irqs, //TODO: Form + Export YAML values don't match
      },
      DebugOptions: {
        dbu_present: "Yes",
      },
      TraceOptions: {
        trace_ena: formData.trace_ena,
        tru_mem: truMemMap[formData.tru_mem],
        tru_PIB_ena: formData.tru_PIB_ena,
        tru_PIB_size: formData.tru_PIB_size,
        tru_sys_ena: formData.tru_sys_ena,
        trace_evt_ena: formData.trace_evt_ena,
        num_trace_sources: 5,
      },
    };
  }
}
