import { M8500Exporter } from '@/data/formConfigurator/M8500/m8500_exporter';
import { I8500Exporter } from '@/data/formConfigurator/I8500/i8500_exporter';
import { P8750Exporter } from '@/data/formConfigurator/P8750/p8750_exporter';
import { getCalculatedValue as getM8500Calc } from '@/data/formConfigurator/M8500/m8500_calculated';
import {
  getDynamicOptions as getM8500Dynamic,
  dynamicDependsOn as m8500DynamicDependsOn,
} from '@/data/formConfigurator/M8500/m8500_dynamicOptions';
import { getCalculatedValue } from '@/data/formConfigurator/formCalculationsRegistry';
import {
  getDynamicOptions,
  getDynamicDependsOn,
} from '@/data/formConfigurator/formDynamicOptionsRegistry';
import {
  CONIGURATOR_PRODUCTS_METADATA,
  ipSocCatalog,
  formRegistry,
} from '@/data/formConfigurator/ipSocRegistry';
import { defineIpModule, defineSocModule } from '@/data/formConfigurator/ipSocPlugin';
import { getFormModule, isSocConfigurator } from '@/utils/configurator/ipSocLookup';
import { COPYRIGHT_MESSAGE } from '@/data/formConfigurator/copyrightMessage';
import type { ExportContext } from '@/types/configurator/formConfigurator/exporterSchemas';

describe('Form Configurator Exporters & Registries', () => {
  const dummyCtx: ExportContext = {
    ipId: 'ip2401',
    formId: 'test_ip',
    formSchema: { sections: [] } as any,
    projectName: 'Test Project',
    configName: 'Default Config',
  };

  describe('COPYRIGHT_MESSAGE', () => {
    it('contains proprietary copyright text', () => {
      expect(COPYRIGHT_MESSAGE).toContain('MIPS TECH PROPRIETARY');
      expect(COPYRIGHT_MESSAGE).toContain('GlobalFoundries');
    });
  });

  describe('IP/SoC plugin factories', () => {
    it('defines form IP and catalog-only SoC modules', () => {
      class MockExp {
        export = jest.fn();
      }
      const formEntry = defineIpModule({
        formId: 'form_ip',
        ipId: 'ip-form',
        displayName: 'Form IP',
        codeName: 'form_ip_backend',
        badgeVariant: 'info',
        form: { name: 'Form IP', id: 'form_ip', sections: [] } as any,
        Exporter: MockExp as any,
      });

      expect(formEntry.formId).toBe('form_ip');
      expect(formEntry.createExporter()).toBeInstanceOf(MockExp);

      const socEntry = defineSocModule({
        formId: 'soc_form',
        ipId: 'ip-soc',
        displayName: 'SoC',
        codeName: 'soc_backend',
        badgeVariant: 'teal',
      });
      expect(socEntry.configuratorType).toBe('soc');
    });
  });

  describe('ipSocRegistry', () => {
    it('exports plugin metadata, catalog, and form registry', () => {
      expect(CONIGURATOR_PRODUCTS_METADATA.length).toBeGreaterThanOrEqual(3);
      expect(ipSocCatalog.length).toBe(CONIGURATOR_PRODUCTS_METADATA.length);
      expect(formRegistry).toHaveProperty('M8500');
      expect(formRegistry).toHaveProperty('I8500');
      expect(formRegistry).toHaveProperty('P8750');
    });

    it('resolves form modules and identifies catalog-only SoCs', () => {
      const m8500 = getFormModule('M8500');
      expect(m8500).toBeDefined();
      expect(m8500?.displayName).toBe('M8500');
      expect(getFormModule('NON_EXISTENT')).toBeUndefined();
      expect(isSocConfigurator('RavenDrive')).toBe(true);
      expect(isSocConfigurator('M8500')).toBe(false);
    });
  });

  describe('M8500 Calculations & Dynamic Options', () => {
    it('calculates ITCM, DTCM, UTCM sizes correctly', () => {
      expect(getM8500Calc('size_of_itcm', { itcm_bank_size: 16, num_itcm_banks: 4 })).toBe(64);
      expect(getM8500Calc('size_of_dtcm', { dtcm_bank_size: '32', num_dtcm_banks: '2' })).toBe(64);
      expect(getM8500Calc('size_of_utcm', { utcm_bank_size: 64, num_utcm_banks: 2 })).toBe(128);
      expect(getM8500Calc('size_of_utcm', {})).toBe(0);
      expect(getM8500Calc('other_question', {})).toBeUndefined();
    });

    it('computes dynamic options for ITCM, DTCM, UTCM banks', () => {
      expect(m8500DynamicDependsOn.num_itcm_banks).toEqual(['itcm_bank_size']);
      expect(m8500DynamicDependsOn.num_dtcm_banks).toEqual(['dtcm_bank_size']);
      expect(m8500DynamicDependsOn.num_utcm_banks).toEqual(['utcm_bank_size']);

      // ITCM
      expect(getM8500Dynamic('num_itcm_banks', { itcm_bank_size: '0' })).toEqual(['0']);
      expect(getM8500Dynamic('num_itcm_banks', { itcm_bank_size: '32' })).toEqual(['1', '2', '4', '8']);

      // DTCM
      expect(getM8500Dynamic('num_dtcm_banks', { dtcm_bank_size: '0' })).toEqual(['0']);
      expect(getM8500Dynamic('num_dtcm_banks', { dtcm_bank_size: '16' })).toEqual(['1', '2', '4', '8']);

      // UTCM
      expect(getM8500Dynamic('num_utcm_banks', { utcm_bank_size: '0' })).toEqual(['0']);
      expect(getM8500Dynamic('num_utcm_banks', { utcm_bank_size: '128' })).toEqual(['2', '4', '8']);
      expect(getM8500Dynamic('num_utcm_banks', { utcm_bank_size: '64' })).toEqual(['2', '4', '8', '16']);

      // Unknown
      expect(getM8500Dynamic('unknown_question', {})).toBeUndefined();
    });

    it('registry delegates to form dynamic options and calculations correctly', () => {
      expect(getCalculatedValue('M8500', 'size_of_itcm', { itcm_bank_size: 8, num_itcm_banks: 2 })).toBe(16);
      expect(getCalculatedValue('UNKNOWN', 'size_of_itcm', {})).toBeUndefined();

      expect(getDynamicOptions('M8500', 'num_itcm_banks', { itcm_bank_size: '0' })).toEqual(['0']);
      expect(getDynamicOptions('UNKNOWN', 'num_itcm_banks', {})).toBeUndefined();

      expect(getDynamicDependsOn('M8500', 'num_itcm_banks')).toEqual(['itcm_bank_size']);
      expect(getDynamicDependsOn('UNKNOWN', 'num_itcm_banks')).toBeUndefined();
    });
  });

  describe('M8500Exporter', () => {
    const exporter = new M8500Exporter();

    it('finalizes valid configuration and handles fpu_present branches', () => {
      const formData = {
        subsystem_base_address: '0x10',
        num_harts: 2,
        l1_icache_size: '32KB',
        l1_dcache_size: '32KB',
        size_of_itcm: 64,
        itcm_bank_size: 16,
        num_itcm_banks: 4,
        size_of_dtcm: 64,
        dtcm_bank_size: 16,
        num_dtcm_banks: 4,
        size_of_utcm: 128,
        utcm_bank_size: 32,
        num_utcm_banks: 4,
        fpu_present: 'Yes',
        trig_support_en: 'Yes',
        biu_parity: 'Yes',
      };

      const result = exporter.finalizeConfig(formData, dummyCtx) as any;
      expect(result.subsystem_base_address).toBe('0x10000000');
      expect(result.num_fp_reg_files).toBe(2);
      expect(result.num_clic_irqs).toBeGreaterThan(0);
      expect(result.num_cic_harts).toBe(16); // 4 corvi * 2 cores * 2 harts
      expect(result.num_harts_dm).toBe(16);
    });

    it('handles fpu_present = No in finalizeConfig', () => {
      const formData = {
        subsystem_base_address: '5',
        num_harts: 1,
        fpu_present: 'No',
      };
      const result = exporter.finalizeConfig(formData, dummyCtx) as any;
      expect(result.num_fp_reg_files).toBe(0);
      expect(result.subsystem_base_address).toBe('0x05000000');
    });

    it('throws error when CLIC IRQ mix exceeds limit', () => {
      // Modify protected/internal or build configuration with excessive IRQs
      const invalidFormData = {
        num_harts: 10, // will result in huge total
      };
      expect(() => exporter.finalizeConfig(invalidFormData, dummyCtx)).toThrow();
    });

    it('builds DV configuration successfully', () => {
      const formData = {
        num_harts: 2,
        fpu_present: 'Yes',
      };
      const dv = exporter.buildDvConfiguration(formData, dummyCtx) as any;
      expect(dv.CorviOption.num_corvi).toBe(4);
      expect(dv.CoreOptions.num_harts).toBe(2);
      expect(dv.CLICOptions.num_clic_irqs).toBeDefined();
      expect(dv.CICConfiguration.num_cic_harts).toBe(16);
    });
  });

  describe('I8500Exporter', () => {
    const exporter = new I8500Exporter();

    it('finalizes configuration with all mapping lookups', () => {
      const formData = {
        dspram_base: '0x12',
        num_cores: 4,
        num_iocus: 1,
        ace: 'Yes',
        mem_width: 128,
        regtc_impl: 'Yes',
        num_aux: 0,
        ugcr: 'Yes',
        l2_cache_size: '512KB',
        l1_icache_size: '32KB',
        l1_dcache_size: '32KB',
        dspram_size: '64KB',
        ispram_size: '64KB',
        num_harts: 2,
        iocu_size: 'M',
        axi_addr_parity: 'Yes',
        axi_data_parity: 'Yes',
        num_irqs: 32,
        n_trace: 2,
        tru_mem: '32',
        tru_ext_bus_type: 'AXI',
        tru_PIB_size: 16,
      };

      const result = exporter.finalizeConfig(formData, dummyCtx) as any;
      expect(result.dspram_address).toBe('0x00120000');
      expect(result.iocu_num_reads).toBe(8);
      expect(result.iocu_num_writes).toBe(8);
      expect(result.tru_mem).toBe(7);
      expect(result.num_clusters).toBe(2);

      // Test dspram_address fallback to dspram_address
      const resWithAddr = exporter.finalizeConfig({ dspram_address: '0x20', iocu_size: 'Unknown' }, dummyCtx) as any;
      expect(resWithAddr.dspram_address).toBe('0x00200000');
      expect(resWithAddr.iocu_num_reads).toBe(0);
      expect(resWithAddr.iocu_num_writes).toBe(0);
      expect(resWithAddr.iocu_sdb_ids).toBe(0);

      // Test dspram_address fallback to "0" and unknown iocu_size
      const resDefault = exporter.finalizeConfig({}, dummyCtx) as any;
      expect(resDefault.dspram_address).toBe('0x00000000');
      expect(resDefault.iocu_num_reads).toBe(0);
      expect(resDefault.iocu_num_writes).toBe(0);
      expect(resDefault.iocu_sdb_ids).toBe(0);
    });

    it('builds DV configuration for I8500', () => {
      const formData = {
        dspram_base: '0x10',
        iocu_size: 'XL',
        tru_mem: '64',
        num_cores: 2,
      };

      const dv = exporter.buildDvConfiguration(formData, dummyCtx) as any;
      expect(dv.CMOptions.num_clusters).toBe(2);
      expect(dv.IOCUOptions.iocu_num_reads).toBe(32);

      // Test buildDvConfiguration with missing/unknown iocu_size and fallback dspram
      const dvFallback = exporter.buildDvConfiguration({ dspram_address: '0x15' }, dummyCtx) as any;
      expect(dvFallback.IOCUOptions.iocu_num_reads).toBe(0);
      expect(dvFallback.IOCUOptions.iocu_num_writes).toBe(0);
      expect(dvFallback.IOCUOptions.iocu_sdb_ids).toBe(0);
      expect(dv.TraceOptions.tru_mem).toBe(8);
    });
  });

  describe('P8750Exporter', () => {
    const exporter = new P8750Exporter();

    it('finalizes configuration with current P8750 mappings', () => {
      const formData = {
        num_cores: 2,
        num_iocus: 2,
        ace: 'Yes',
        mem_width: 256,
        regtc_impl: 'No',
        num_aux: 1,
        aux0_data_width: 64,
        ugcr: 'No',
        l2_cache_size: '1MB',
        l1_icache_size: '64KB',
        l1_dcache_size: '64KB',
        num_harts: 4,
        iocu_size: 'L',
        axi_addr_parity: 'Yes',
        axi_data_parity: 'Yes',
        num_irqs: 64,
        tru_mem: '16',
        tru_PIB_size: 32,
      };

      const result = exporter.finalizeConfig(formData, dummyCtx) as any;
      expect(result.num_clusters).toBe(4);
      expect(result.iocu_num_reads).toBe(16);
      expect(result.tru_mem).toBe(6);
      expect(result.fpu_present).toBe('Yes');

      // Test unknown/undefined iocu_size fallback
      const resultFallback = exporter.finalizeConfig({ iocu_size: 'Unknown' }, dummyCtx) as any;
      expect(resultFallback.iocu_num_reads).toBe(0);
      expect(resultFallback.iocu_num_writes).toBe(0);
      expect(resultFallback.iocu_sdb_ids).toBe(0);
    });

    it('builds DV configuration for P8750', () => {
      const formData = {
        iocu_size: 'S',
        tru_mem: '16',
      };

      const dv = exporter.buildDvConfiguration(formData, dummyCtx) as any;
      expect(dv.CMOptions.num_clusters).toBe(4);
      expect(dv.IOCUOptions.iocu_num_reads).toBe(4);
      expect(dv.TraceOptions.tru_mem).toBe(6);

      // Test buildDvConfiguration with unknown iocu_size fallback
      const dvFallback = exporter.buildDvConfiguration({ iocu_size: 'Unknown' }, dummyCtx) as any;
      expect(dvFallback.IOCUOptions.iocu_num_reads).toBe(0);
      expect(dvFallback.IOCUOptions.iocu_num_writes).toBe(0);
      expect(dvFallback.IOCUOptions.iocu_sdb_ids).toBe(0);
    });
  });

  describe('BaseExporter helper methods', () => {
    const exp: any = new M8500Exporter();

    it('zeros out nested objects, numbers, strings, and preserves other types', () => {
      const input = {
        num: 42,
        str: 'hello',
        bool: true,
        arr: [1, 2],
        nested: {
          subNum: 10,
          subStr: 'world',
          subBool: false,
        },
      };

      const result = exp.zeroOutObject(input);
      expect(result).toEqual({
        num: 0,
        str: '',
        bool: true,
        arr: [1, 2],
        nested: {
          subNum: 0,
          subStr: '',
          subBool: false,
        },
      });
    });

    it('cleans raw form data with hidden questions and various export types', () => {
      const mockSchema = {
        sections: [
          {
            id: 'sec1',
            questions: [
              {
                id: 'q_yesno',
                exportType: 'yesno',
                showIf: [{ field: 'show_all', condition: '=', value: true }],
              },
              {
                id: 'q_number',
                exportType: 'number',
                showIf: [{ field: 'show_all', condition: '=', value: true }],
              },
              {
                id: 'q_custom',
                exportType: 'custom_type',
                showIf: [{ field: 'show_all', condition: '=', value: true }],
              },
              {
                id: 'q_shown',
                exportType: 'number',
                showIf: [{ field: 'show_all', condition: '=', value: false }],
              },
            ],
          },
        ],
      };

      const ctxWithSchema = {
        ...dummyCtx,
        formSchema: mockSchema,
      };

      const rawData = {
        show_all: false,
        q_shown: '123',
      };

      const cleaned = exp.cleanRawFormData(rawData, ctxWithSchema);
      expect(cleaned.q_yesno).toBe('No');
      expect(cleaned.q_number).toBe(0);
      expect(cleaned.q_custom).toBe(0);
      expect(cleaned.q_shown).toBe(123);
    });
  });
});
