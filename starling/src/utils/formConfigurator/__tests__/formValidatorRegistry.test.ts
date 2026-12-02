import { customValidators } from "@/utils/formConfigurator/formValidatorRegistry";

describe("utils/formConfigurator/formValidatorRegistry", () => {
  test("coreIocuSum validates sum of cores and iocus is between 1 and 8", () => {
    expect(customValidators.coreIocuSum(null, { num_cores: 4, num_iocus: 2 })).toBe(true);
    expect(customValidators.coreIocuSum(null, { num_cores: 1, num_iocus: 0 })).toBe(true);
    expect(customValidators.coreIocuSum(null, { num_cores: 0, num_iocus: 0 })).toBe(
      "The sum of Cores + IOCUs must be between 1 and 8"
    );
    expect(customValidators.coreIocuSum(null, { num_cores: 6, num_iocus: 4 })).toBe(
      "The sum of Cores + IOCUs must be between 1 and 8"
    );
  });

  test("clicCorviIrqLimit validates mix <= 52 and total <= 96", () => {
    // Valid configuration
    expect(
      customValidators.clicCorviIrqLimit(2, {
        num_cores_per_corvi: 2,
        num_clic_per_hart_irqs: 4,
        num_clic_per_core_irqs: 16,
        num_clic_global_corvi_irqs: 32,
      })
    ).toBe(true);

    // Mix > 52 (e.g. 20 + 20 + 20 = 60)
    const mixError = customValidators.clicCorviIrqLimit(1, {
      num_cores_per_corvi: 1,
      num_clic_per_hart_irqs: 20,
      num_clic_per_core_irqs: 20,
      num_clic_global_corvi_irqs: 20,
    });
    expect(mixError).toContain("CLIC IRQ mix is 60 (max 52)");

    // Total > 96
    const totalError = customValidators.clicCorviIrqLimit(4, {
      num_cores_per_corvi: 4,
      num_clic_per_hart_irqs: 4,
      num_clic_per_core_irqs: 16,
      num_clic_global_corvi_irqs: 32,
    });
    expect(totalError).toContain("Corvi external IRQs are");
  });

  test("evenNumberOnly checks even numbers", () => {
    expect(customValidators.evenNumberOnly(4)).toBe(true);
    expect(customValidators.evenNumberOnly("2")).toBe(true);
    expect(customValidators.evenNumberOnly(5)).toBe("Value must be even");
  });

  test("integersOnly checks integer values", () => {
    expect(customValidators.integersOnly(10)).toBe(true);
    expect(customValidators.integersOnly("123")).toBe(true);
    expect(customValidators.integersOnly(10.5)).toBe("Value must be an integer");
    expect(customValidators.integersOnly("abc")).toBe("Value must be an integer");
  });

  test("hexValue checks valid hex with or without 0x", () => {
    expect(customValidators.hexValue("80000000")).toBe(true);
    expect(customValidators.hexValue("0x80000000")).toBe(true);
    expect(customValidators.hexValue("0Xabcd1234")).toBe(true);
    expect(customValidators.hexValue("zzzz")).toBe(
      "Enter a valid hex value (e.g. 80000000 or 0x80000000)"
    );
    expect(customValidators.hexValue("")).toBe(
      "Enter a valid hex value (e.g. 80000000 or 0x80000000)"
    );
  });

  test("aligned64kb checks 64KB alignment", () => {
    expect(customValidators.aligned64kb("8000")).toBe(true);
    expect(customValidators.aligned64kb("1000")).toBe(true);
    expect(customValidators.aligned64kb("800000")).toBe("Enter 1–4 hex digits (e.g. 8000)");
    expect(customValidators.aligned64kb("xyz")).toBe("Enter 1–4 hex digits (e.g. 8000)");
  });

  test("aligned4mb checks 4MB alignment digits", () => {
    expect(customValidators.aligned4mb("80")).toBe(true);
    expect(customValidators.aligned4mb("40")).toBe(true);
    expect(customValidators.aligned4mb("0x80")).toBe(true);
    expect(customValidators.aligned4mb("800")).toBe("Enter 1–2 hex digits (e.g. 80)");
    expect(customValidators.aligned4mb("zzz")).toBe("Enter 1–2 hex digits (e.g. 80)");
  });
});
