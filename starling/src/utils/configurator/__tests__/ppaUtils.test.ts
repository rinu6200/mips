import {
  parsePvtCorner,
} from "@/utils/configurator/ppa/formatPvtCorner";
import {
  flattenPpaHierarchy,
  findPpaModuleOption,
  PPA_ROOT_MODULE_ID,
} from "@/utils/configurator/ppa/flattenPpaHierarchy";
import type { PpaHierarchyNode } from "@/types/configurator/ppa/ppaApiSchemas";

describe("utils/configurator/ppa", () => {
  describe("formatPvtCorner", () => {
    test("parsePvtCorner extracts process, voltage, temperature", () => {
      const parts = parsePvtCorner("TT0P75V85C");
      expect(parts).toEqual({
        process: "TT",
        voltage: "0.75 V",
        temperature: "85 °C",
      });
    });

    test("parsePvtCorner handles invalid or empty strings", () => {
      expect(parsePvtCorner("")).toBeNull();
      expect(parsePvtCorner(null)).toBeNull();
      expect(parsePvtCorner(undefined)).toBeNull();
      expect(parsePvtCorner("INVALID_CORNER")).toBeNull();
    });

    test("parsePvtCorner parses slow process corners", () => {
      expect(parsePvtCorner("SS0P65V125C")).toEqual({
        process: "SS",
        voltage: "0.65 V",
        temperature: "125 °C",
      });
    });
  });

  describe("flattenPpaHierarchy", () => {
    const mockRoot: PpaHierarchyNode = {
      display_name: "TopLevel",
      ppa: null,
      children: [
        {
          display_name: "SubBlock1",
          ppa: { frequency_mhz: 1200 } as any,
          children: [
            {
              display_name: "LeafBlock",
              ppa: { frequency_mhz: 1000 } as any,
              children: [],
            },
          ],
        },
        {
          display_name: "SubBlock2",
          ppa: null,
          children: [],
        },
      ],
    };

    test("flattenPpaHierarchy flattens tree in depth-first order", () => {
      const flat = flattenPpaHierarchy(mockRoot);
      expect(flat).toHaveLength(4);
      expect(flat[0]).toEqual({
        id: PPA_ROOT_MODULE_ID,
        name: "TopLevel",
        ppa: null,
        depth: 0,
      });
      expect(flat[1].id).toBe("TopLevel/SubBlock1");
      expect(flat[1].depth).toBe(1);
      expect(flat[2].id).toBe("TopLevel/SubBlock1/LeafBlock");
      expect(flat[2].depth).toBe(2);
      expect(flat[3].id).toBe("TopLevel/SubBlock2");
      expect(flat[3].depth).toBe(1);
    });

    test("findPpaModuleOption finds module by id", () => {
      const flat = flattenPpaHierarchy(mockRoot);
      const found = findPpaModuleOption(flat, "TopLevel/SubBlock1/LeafBlock");
      expect(found?.name).toBe("LeafBlock");

      expect(findPpaModuleOption(flat, "non-existent")).toBeUndefined();
    });
  });
});

