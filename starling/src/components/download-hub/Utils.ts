import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";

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

export const findProductById = async (productId: string) => {
  const res = await http.get(`${API_ENDPOINTS.PRODUCT_BY_ID}/${productId}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json())?.product as ProductDetail;
};

export type ProductDetail = {
  name: string;
  productId: string;
  productDescription: string;
  download: string;
  artifactoryPath?: string;
  isMips?: boolean;
};

export const normalize = (s: string) =>
  s ? s.normalize("NFKC").trim().toLowerCase() : "";

export const normalizePathname = (s: string) =>
  decodeURIComponent(s).replace(/\/+$/, "");
