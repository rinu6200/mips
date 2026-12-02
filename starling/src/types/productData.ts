// Attribute names in the product master table, exactly as in the source CSV headers.
export const MASTER_PRODUCT_COLUMNS = [
  "MIPS_Business_Unit", "Line", "Family", "Support_Product L1", "ProductId", "BU", "Name",
  "Recommended Name", "Description", "Base_Add-on", "Lifecycle", "IsDeleted", "GF License",
  "GF License Date", "ProductSource", "AccountAssignmentGroup", "Price", "Currency", "ECSDate",
  "ProductType", "LCAStatus", "LCAReason", "EOLDate", "ExportControl_ECCN", "IP_Type",
  "IsTempKeyAllowed", "LCAEndDate", "ValuePoolClassification", "ShippedFrom", "RecStatus",
  "PMM_UserId", "SalesApproval", "SalesStatus", "SalesInstructions", "RoyaltyCollectingProductId",
  "RoyaltyCollectingProduct", "Fee", "Inbound_Type", "Category", "Applicable", "IP_Protocol",
  "IP_SubProtocol", "IP_ASILCompliant", "Country_of_ Origin", "Unit_Group", "Default_Unit",
  "Decimals_Supported", "Modified By", "Modified", "Created",
] as const;

export type MasterProductColumn = (typeof MASTER_PRODUCT_COLUMNS)[number];

export type MasterProduct = { id: string } & Record<MasterProductColumn, string>;

export interface BomDetail {
  id: string;
  parentProductId: string;
  itemNumber: string;
  componentProductId: string;
  componentProductQty: string;
  recStatus: string;
  isDeleted: string;
  componentDescription: string;
  modified: string;
}

// Attribute names in the BOF table, exactly as in the source CSV headers.
export const BOF_COLUMNS = [
  "Material", "Versions", "Version_Description", "Version_Status", "Version_Start_Date",
  "Version_End_Date", "Primary_Daemon", "Sec_Daemon", "CVD_Flag", "TK?", "Sa.Status",
  "BOF_Status", "Feature_Status", "Feature_Name", "TK_2?", "Primary_Fe", "Qty", "IsDeleted",
] as const;

export type BofColumn = (typeof BOF_COLUMNS)[number];

export type BofDetail = { id: string } & Record<BofColumn, string>;

// Columns matched by the BOF tab search; kept in line with the backend's BOF_SEARCH_FIELDS.
export const BOF_SEARCH_COLUMNS: BofColumn[] = ["Material", "Feature_Name", "Versions", "Version_Description"];

export type ProductDataTab = "Master Products" | "BOM Details" | "BOF Details";
