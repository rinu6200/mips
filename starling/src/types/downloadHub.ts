export type DownloadProduct = {
  productLine: string;
  productFamily: string;
  productId: string;
  productName: string;
  productDescription: string;
  download: string;
};
export type DownloadProductHierarchy = {
  name: string;
  family: {
    name: string;
    products: {
      name: string;
      productId: string;
      productDescription: string;
      download: string;
    }[];
  }[];
}[];
export const PRODUCTS_HIERARCHY = [
  { fieldName: "name", level: 0 },
  { fieldName: "family", level: 1 },
  { fieldName: "products", level: 2 },
];

export type ComponentFile = {
  name: string;
  url: string;
  date?: string;
  deliverablePostedDate?: string;
  size?: string;
};

export type ComponentFolder = {
  version: string;
  files: ComponentFile[];
  date?: string;
  deliverablePostedDate?: string;
};

export type PartnerTreeNode = {
  name: string;
  path: string;
  type: "folder" | "file";
  files?: ComponentFile[];
  subfolders?: PartnerTreeNode[];
};

export type PartnerShareResponse = {
  exists: boolean;
  siteId?: string;
  groupName?: string;
  totalCount: number;
  folders: ComponentFolder[];
  tree?: PartnerTreeNode;
};

export type ProductComponent = {
  componentName: string;
  productCodes?: string[];
  folders: ComponentFolder[];
  date?: string;
  deliverablePostedDate?: string;
  isLoading?: boolean;
  isPartnerShare?: boolean;
  partnerTree?: PartnerTreeNode;
  partnerGroupName?: string;
  totalCount?: number;
};

export type ProductDetail = {
  name: string;
  productId: string;
  productDescription?: string;
  components: ProductComponent[];
  isMips?: boolean;
  isCustomer?: boolean;
  mipsProducts?: ProductItem[];
  isStreaming?: boolean;
  streamingPage?: number;
  partnerShare?: PartnerShareResponse;
};

export type ProductItem = {
  productId: string;
  name: string;
  productLine: string;
  productFamily: string;
  partId?: string;
  componentCount?: number;
  components?: ProductComponent[];
};

export type EntitlementProductsPage = {
  success?: boolean;
  pageNumber: number;
  batchSize: number;
  hasMore?: boolean;
  products: Record<
    string,
    {
      productId: string;
      productName: string;
      productLine: string;
      productFamily: string;
    }
  >;
};

export type DownloadTreeProduct = {
  name: string;
  productId: string;
  productDescription: string;
  download: string;
};

export type AccountSite = {
  id: string;
  name: string;
};
