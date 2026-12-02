import Dexie, { type Table } from "dexie";
import type { BofDetail } from "@/types/productData";

class BofDatabase extends Dexie {
  bofRecords!: Table<BofDetail>;

  constructor() {
    super("bof-catalogue");
    this.version(1).stores({
      bofRecords: "id, material, featureName, versionDescription",
    });
    // v2: adds indexes for all client-side search fields
    this.version(2).stores({
      bofRecords: "id, material, featureName, versionDescription, materialDescription, featureId",
    });
    // v3: materialDescription/primaryFe dropped from API, featuresRowId added
    this.version(3).stores({
      bofRecords: "id, material, featureName, versionDescription, featureId, featuresRowId",
    });
    // v4: new BOF table columns (Material, Feature_Name, ...). Cached rows use the old
    // shape, so drop them on upgrade instead of showing them until the background refresh.
    this.version(4)
      .stores({
        bofRecords: "id, Material, Feature_Name",
      })
      .upgrade(/* istanbul ignore next */ (tx) => tx.table("bofRecords").clear());
  }
}

export const bofDb = new BofDatabase();
