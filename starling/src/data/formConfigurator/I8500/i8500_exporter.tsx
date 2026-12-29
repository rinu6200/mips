import { BaseConfigExporter, optionForExportCode } from "@/utils/formConfigurator/exporter";
import { ExportContext } from "@/types/configurator/formConfigurator/exporterSchemas";
// define a tighter type later
export type I8500FormData = any;

const truMemMap: Record<string, number> = {
  "0": 0,
  "16": 6,
  "32": 7,
  "64": 8,
};

function exportDspramAddress(formData: I8500FormData): string {
  const high = String(formData.dspram_address ?? formData.dspram_base ?? "0")
    .trim()
    .replace(/^0x/i, "");
  return `0x${high.padStart(4, "0")}0000`;
}

export class I8500Exporter extends BaseConfigExporter<I8500FormData> {
  decodePersistedValue(questionId: string, value: unknown): unknown {
    if (questionId !== "tru_mem") return value;
    return optionForExportCode(truMemMap, value);
  }

  protected sectionKeyMap = {
    core_options: ["I8500Configuration.CoreOptions"],
    iocu_options: ["I8500Configuration.IOCUOptions"],
  };

  finalizeConfig(formData: I8500FormData, _ctx: ExportContext) {
    const iocuSizeMap: Record<string, { num_reads: number; num_writes: number; sdb_ids: number }> = {
      '0': {num_reads: 0, num_writes: 0, sdb_ids: 0},
      'S': {num_reads: 4, num_writes: 4, sdb_ids: 4},
      'M': {num_reads: 8, num_writes: 8, sdb_ids: 8},
      'L': {num_reads: 16, num_writes: 12, sdb_ids: 16},
      'XL': {num_reads: 32, num_writes: 24, sdb_ids: 32},
    };

    const result = {
      num_clusters: 2,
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
      num_relay_stages_cm_mcp_core: 2,
      num_pipes: 1,
      ugcr: formData.ugcr,
      dspram_address: exportDspramAddress(formData),
      disable_dvm: "No",

      l2_cache_size: formData.l2_cache_size,
      l2_pref: "Yes",
      l2_mem_sdb_override: 16,
      l2_pfu_sdb_override: 8,
      l2_num_intv_override: 0, //Calcuation required

      l1_icache_size: formData.l1_icache_size,
      l1_dcache_size: formData.l1_dcache_size, //Need dynamic compute. role based options
      dspram_size: formData.dspram_size,
      ispram_size: formData.ispram_size,
      num_harts: formData.num_harts,
      vtlb_size: 128,
      fpu_present: "Yes",
      l1bc: "No", //Requires computation - role based Q: What shoud it be set to if not MSFT user?
    
      iocu_size: formData.iocu_size, //Q: Lower case?
      iocu_num_reads: iocuSizeMap[formData.iocu_size]?.num_reads ?? 0,
      iocu_num_writes: iocuSizeMap[formData.iocu_size]?.num_writes ?? 0,
      iocu_sdb_ids: iocuSizeMap[formData.iocu_size]?.sdb_ids ?? 0,
      iocu_user_width: 8,
      // iocu_user_width: Number(formData.iocu_user_width) || 0, //Hiding this field from UI for now
    
      ecc: "Yes",
      axi_addr_parity: formData.axi_addr_parity,
      axi_data_parity: formData.axi_data_parity,
    
      num_irqs: formData.num_irqs,
    
      n_trace: formData.n_trace,
      tru_mem: truMemMap[formData.tru_mem],
      tru_ext_bus_type: formData.tru_ext_bus_type,
      tru_PIB_size: formData.tru_PIB_size,
        
    };

    return result;
  }

  buildDvConfiguration(formData: I8500FormData, _ctx: ExportContext): Record<string, unknown> {
    const iocuSizeMap: Record<string, { num_reads: number; num_writes: number; sdb_ids: number }> = {
      '0': {num_reads: 0, num_writes: 0, sdb_ids: 0},
      'S': {num_reads: 4, num_writes: 4, sdb_ids: 4},
      'M': {num_reads: 8, num_writes: 8, sdb_ids: 8},
      'L': {num_reads: 16, num_writes: 12, sdb_ids: 16},
      'XL': {num_reads: 32, num_writes: 24, sdb_ids: 32},
    };

    return {
      CMOptions: {
        num_clusters: 2,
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
        num_relay_stages_cm_mcp_core: 2,
        num_pipes: 1,
        ugcr: formData.ugcr,
        disable_dvm: "No",
      },
      L2CacheOptions: {
        l2_cache_size: formData.l2_cache_size,
        l2_pref: "Yes",
        l2_mem_sdb_override: 16,
        l2_pfu_sdb_override: 8,
        l2_num_intv_override: 0, //Calcuation required
      },
      CoreOptions: {
        l1_icache_size: formData.l1_icache_size,
        l1_dcache_size: formData.l1_dcache_size,
        dspram_size: formData.dspram_size,
        ispram_size: formData.ispram_size,
        num_harts: formData.num_harts,
        vtlb_size: 128,
        fpu_present: "Yes",
        l1bc: "No", //Requires computation - role based Q: What shoud it be set to if not MSFT user?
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
        ecc: "Yes",
        axi_addr_parity: formData.axi_addr_parity,
        axi_data_parity: formData.axi_data_parity,
      },
      InterruptOptions: {
        num_irqs: formData.num_irqs,
      },
      TraceOptions: {
        n_trace: formData.n_trace,
        tru_mem: truMemMap[formData.tru_mem],
        tru_ext_bus_type: formData.tru_ext_bus_type,
        tru_PIB_size: formData.tru_PIB_size,
      },
    };
  }
}
