// TODO: delete this file or begin using the formDataSchemas from the formSchema.ts file
export interface  I8500FormData {
  num_cores: number;
  num_iocus: number;
  ace: boolean;
  mem_width: number;

  c_mem_ext_clk_en: string,
  regtc_impl: string,
  num_aux: number,
  aux0_data_width: number,
  aux1_data_width: number,
  aux2_data_width: number,
  aux3_data_width: number,
  num_relay_stages_cm_mcp_core: number,
  num_pipes: number,
  ugcr: boolean,
  disable_dvm: boolean,

  l2_cache_size: number,
  l2_pref: string,
  l2_mem_sdb_override: number,
  l2_pfu_sdb_override: number,
  l2_num_intv_override: number, 

  l1_icache_size: number,
  l1_dcache_size: number,
  dspram_size: number,
  ispram_size: number,
  num_harts: number,
  vtlb_size: number,
  fpu_present: string,
  l1bc: string,

  iocu_size: string, 
  iocu_num_reads: number,
  iocu_num_writes: number,
  iocu_sdb_ids: number,
  iocu_user_width: number,
  // iocu_user_width: Number(formData.iocu_user_width) || 0, //Hiding this field from UI for now

  ecc: string,
  axi_addr_parity: string,
  axi_data_parity: string,

  num_irqs: number,

  n_trace: string,
  tru_mem: number,
  tru_ext_bus_type: string,
  tru_PIB_size: number,
}


export interface  M8500FormData {
  num_cores: number;
  num_iocus: number;
  ace: boolean;
  mem_width: number;
}