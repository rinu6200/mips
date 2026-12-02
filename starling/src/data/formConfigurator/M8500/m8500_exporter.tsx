import { BaseConfigExporter } from "@/utils/formConfigurator/exporter";
import { ExportContext } from "@/types/configurator/formConfigurator/exporterSchemas";
// define a tighter type later
export type M8500FormData = any;

function exportSubsystemBaseAddress(formData: M8500FormData): string {
  const high = String(formData.subsystem_base_address ?? formData.subsystem_base ?? "0")
    .trim()
    .replace(/^0x/i, "");
  return `0x${high.padStart(2, "0")}000000`;
}

export class M8500Exporter extends BaseConfigExporter<M8500FormData> {
  finalizeConfig(formData: M8500FormData, ctx: ExportContext) {
    const num_fp_reg_files = formData.fpu_present === "Yes" ? formData.num_harts : 0;

    // --------- Build Config object ---------
    let m8500Configuration = {

      num_corvi: 4,
      num_cores_per_corvi: 2,
      mft_bus_interface_width: 128,
      flash_port_en: "Yes",
      ll_port_en: "Yes",
      prs_dma_port_en: "Yes",
      num_gpio_ports: 64,
      num_mailbox_events: 64,
      watchdog_timers: "Internal",
      subsystem_base_address: exportSubsystemBaseAddress(formData),

      num_harts: formData.num_harts,
      l1_icache_size: formData.l1_icache_size,
      l1_dcache_size: formData.l1_dcache_size,
      itcm_size: formData.size_of_itcm,
      itcm_bank_size_kb: formData.itcm_bank_size,
      num_itcm_banks: formData.num_itcm_banks,
      dtcm_size: formData.size_of_dtcm,
      dtcm_bank_size_kb: formData.dtcm_bank_size,
      num_dtcm_banks: formData.num_dtcm_banks,
      utcm_size: formData.size_of_utcm,
      utcm_bank_size_kb: formData.utcm_bank_size,
      num_utcm_banks: formData.num_utcm_banks,
      fpu_present: formData.fpu_present,
      num_fp_reg_files: num_fp_reg_files,
      trig_support_en: formData.trig_support_en,
      num_perf_counters_per_hart: 4,

      pmp_spmp_csr_entries_per_hart: 64,
      worldguard_support_en: "Yes",
      biu_parity: formData.biu_parity,

      num_clic_irqs: 0, //calculated later
      num_clic_per_hart_irqs: 4,
      num_clic_per_core_irqs: 16,
      num_clic_global_corvi_irqs: 32,
      num_clic_irq_control_bits: 8,
      num_clic_rtmt_wake_events: 16,

      num_instruction_breakpoints_per_hart: 8,
      num_data_breakpoints_per_hart: 4,

      num_cic_irqs: 64,
      num_cic_harts: 0, // calculated: num_corvi * num_cores_per_corvi * num_harts

      num_harts_dm: 0, // calculated: num_corvi * num_cores_per_corvi * num_harts

      smem_sink: "Yes",
      oft_trace_sink: "PIB",
      num_trace_sources: 2, //Calculation needed: Need more clarity; Calculate as num_corvi.   Default to 2. 
    }

    // --------- Calculated Config obj fields --------- 

    const calculateClicInterrupts = () => {
      const { num_harts, num_cores_per_corvi, num_clic_per_hart_irqs, num_clic_per_core_irqs, num_clic_global_corvi_irqs } = m8500Configuration;
      /* istanbul ignore next */
      if (num_clic_per_hart_irqs + num_clic_per_core_irqs + num_clic_global_corvi_irqs > 52) {
        throw new Error("CLIC IRQ mix exceeds 52 (per-hart + per-core + global)");
      }
      const total =
        num_harts * num_cores_per_corvi * num_clic_per_hart_irqs +
        num_cores_per_corvi * num_clic_per_core_irqs +
        num_clic_global_corvi_irqs;
      if (total > 96) throw new Error(`Corvi external IRQs (${total}) exceed 96`);
      return total;
    };

    const num_trace_sources = m8500Configuration.num_corvi ?? 2;
    const totalHarts =
      m8500Configuration.num_corvi *
      m8500Configuration.num_cores_per_corvi *
      m8500Configuration.num_harts;

    m8500Configuration.num_clic_irqs = calculateClicInterrupts();
    m8500Configuration.num_trace_sources = num_trace_sources;
    m8500Configuration.num_cic_harts = totalHarts;
    m8500Configuration.num_harts_dm = totalHarts;

    return m8500Configuration;
  }

  buildDvConfiguration(formData: M8500FormData, _ctx: ExportContext): Record<string, unknown> {
    const num_fp_reg_files = formData.fpu_present === "Yes" ? formData.num_harts : 0;

    let m8500Configuration = {
      CorviOption: {
        num_corvi: 4,
        num_cores_per_corvi: 2,
        mft_bus_interface_width: 128,
        flash_port_en: "Yes",
        ll_port_en: "Yes",
        prs_dma_port_en: "Yes",
        num_gpio_ports: 64,
        num_mailbox_events: 64,
        watchdog_timers: "Internal",
      },

      CoreOptions: {
        num_harts: formData.num_harts,
        l1_icache_size: formData.l1_icache_size,
        l1_dcache_size: formData.l1_dcache_size,
        itcm_size: formData.size_of_itcm,
        itcm_bank_size_kb: formData.itcm_bank_size,
        num_itcm_banks: formData.num_itcm_banks,
        dtcm_size: formData.size_of_dtcm,
        dtcm_bank_size_kb: formData.dtcm_bank_size,
        num_dtcm_banks: formData.num_dtcm_banks,
        utcm_size: formData.size_of_utcm,
        utcm_bank_size_kb: formData.utcm_bank_size,
        num_utcm_banks: formData.num_utcm_banks,
        fpu_present: formData.fpu_present,
        num_fp_reg_files: num_fp_reg_files,
        trig_support_en: formData.trig_support_en,
        num_perf_counters_per_hart: 4,
      },

      ProtectionOptions: {
        pmp_spmp_csr_entries_per_hart: 64,
        worldguard_support_en: "Yes",
        biu_parity: formData.biu_parity,
      },

      CLICOptions: {
        num_clic_irqs: 0, //calculated later
        num_clic_per_hart_irqs: 4,
        num_clic_per_core_irqs: 16,
        num_clic_global_corvi_irqs: 32,
        num_clic_irq_control_bits: 8,
        num_clic_rtmt_wake_events: 16,
      },

      CoreDebugOptions: {
        num_instruction_breakpoints_per_hart: 8,
        num_data_breakpoints_per_hart: 4,
      },

      // Section might require separate YAML file
      CICConfiguration: {
        num_cic_irqs: 64,
        num_cic_harts: 0, // calculated: num_corvi * num_cores_per_corvi * num_harts
      },

      DBMConfiguration: {
        num_harts_dm: 0, // calculated: num_corvi * num_cores_per_corvi * num_harts
      },

      TraceFunnelConfiguration: {
        smem_sink: "Yes",
        oft_trace_sink: "PIB",
        // TODO: min val set to num_corvi, can exceed num_corvi in the future
        num_trace_sources: 2, //Calculation needed: Need more clarity; Calculate as num_corvi.   Default to 2. 
      },
    };

    const calculateClicInterrupts = () => {
      const { CoreOptions: core, CorviOption: corvi, CLICOptions: clic } = m8500Configuration;
      /* istanbul ignore next */
      if (clic.num_clic_per_hart_irqs + clic.num_clic_per_core_irqs + clic.num_clic_global_corvi_irqs > 52) {
        throw new Error("CLIC IRQ mix exceeds 52 (per-hart + per-core + global)");
      }
      const total =
        core.num_harts * corvi.num_cores_per_corvi * clic.num_clic_per_hart_irqs +
        corvi.num_cores_per_corvi * clic.num_clic_per_core_irqs +
        clic.num_clic_global_corvi_irqs;
      if (total > 96) throw new Error(`Corvi external IRQs (${total}) exceed 96`);
      return total;
    };

    // TODO: 
    const num_trace_sources = m8500Configuration.CorviOption?.num_corvi ?? 2;
    const totalHarts =
      m8500Configuration.CorviOption.num_corvi *
      m8500Configuration.CorviOption.num_cores_per_corvi *
      m8500Configuration.CoreOptions.num_harts;

    m8500Configuration.CLICOptions.num_clic_irqs = calculateClicInterrupts();
    m8500Configuration.TraceFunnelConfiguration.num_trace_sources = num_trace_sources;
    m8500Configuration.CICConfiguration.num_cic_harts = totalHarts;
    m8500Configuration.DBMConfiguration.num_harts_dm = totalHarts;

    return m8500Configuration;
  }
}
