import {
    isSpecialMetaWareEvalProduct,
    getJiraLicenseTypeValue,
    getLicenseTypeOptionsForProduct,
    getLicenseSpecs,
    SPECIAL_METAWARE_EVAL_PRODUCT_OPTIONAL_LABELS,
    SPECIAL_METAWARE_EVAL_PRODUCT_NODE_LOCKED_LABELS,
} from '@/utils/licenseUtils';

describe('licenseUtils', () => {
    describe('isSpecialMetaWareEvalProduct', () => {
        it('identifies special optional metaware products', () => {
            SPECIAL_METAWARE_EVAL_PRODUCT_OPTIONAL_LABELS.forEach((label) => {
                expect(isSpecialMetaWareEvalProduct(label)).toBe(true);
                expect(isSpecialMetaWareEvalProduct(`  ${label}  `)).toBe(true);
            });
            expect(isSpecialMetaWareEvalProduct('Standard Product')).toBe(false);
            expect(isSpecialMetaWareEvalProduct('')).toBe(false);
            expect(isSpecialMetaWareEvalProduct(null as any)).toBe(false);
            expect(isSpecialMetaWareEvalProduct(undefined as any)).toBe(false);
        });
    });

    describe('getJiraLicenseTypeValue', () => {
        it('returns Uncounted Node-Locked for special metaware eval products', () => {
            expect(getJiraLicenseTypeValue(SPECIAL_METAWARE_EVAL_PRODUCT_OPTIONAL_LABELS[0])).toBe('Uncounted Node-Locked');
        });

        it('returns Uncounted Node-Locked for node locked products', () => {
            expect(getJiraLicenseTypeValue('ASIP Programmer for VPU_Orin')).toBe('Uncounted Node-Locked');
        });

        it('returns Network/Floating for standard floating products', () => {
            expect(getJiraLicenseTypeValue('Standard Floating Product')).toBe('Network/Floating');
            expect(getJiraLicenseTypeValue(null as any)).toBe('Network/Floating');
            expect(getJiraLicenseTypeValue(undefined as any)).toBe('Network/Floating');
        });
    });

    describe('getLicenseTypeOptionsForProduct', () => {
        it('returns default options for empty product string', () => {
            expect(getLicenseTypeOptionsForProduct('')).toEqual(['Uncounted Node-Locked']);
            expect(getLicenseTypeOptionsForProduct('   ')).toEqual(['Uncounted Node-Locked']);
        });

        it('returns both options for special metaware products', () => {
            expect(getLicenseTypeOptionsForProduct(SPECIAL_METAWARE_EVAL_PRODUCT_OPTIONAL_LABELS[0])).toEqual([
                'Uncounted Node-Locked',
                'Network/Floating',
            ]);
        });

        it('returns single jira type for non-special products', () => {
            expect(getLicenseTypeOptionsForProduct('Some Product')).toEqual(['Network/Floating']);
        });
    });

    describe('getLicenseSpecs', () => {
        it('returns 365 days duration for ARC nSIM or nSIM Free', () => {
            const spec1 = getLicenseSpecs('ARC nSIM Pro');
            expect(spec1.duration).toBe('365 days');

            const spec2 = getLicenseSpecs('nSIM Free Edition');
            expect(spec2.duration).toBe('365 days');
        });

        it('returns 180 days duration for MetaWare Aurix Toolkit', () => {
            const spec = getLicenseSpecs('MetaWare Aurix Toolkit');
            expect(spec.duration).toBe('180 days');
        });

        it('returns 30 days duration and default floating type for other products', () => {
            const spec = getLicenseSpecs('Standard Product');
            expect(spec.duration).toBe('30 days');
            expect(spec.type).toBe('Single-site floating network license');
            expect(spec.quantity).toBe('1');
            expect(spec.use).toBe('Evaluation use');
        });

        it('returns node locked type for node locked labels', () => {
            SPECIAL_METAWARE_EVAL_PRODUCT_NODE_LOCKED_LABELS.forEach((label) => {
                const spec = getLicenseSpecs(label);
                expect(spec.type).toBe('Uncounted Node-Locked');
            });
        });
    });
});
