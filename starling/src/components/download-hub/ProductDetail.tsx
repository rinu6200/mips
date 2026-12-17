import { useState, useEffect, useRef } from "react";
import {
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Folder,
  FileText,
  Box,
  Download,
  Search,
  Archive,
  FileCog,
  Binary,
  File,
  Package,
  FileBadge,
  Cpu,
  Code2,
  Calendar,
  Loader2,
} from "lucide-react";
import {
  Card,
  CardHeader,
  Badge,
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
  Heading,
  Text,
  IconBadge,
  Input,
  Skeleton,
  useToast,
  Empty,
} from "@/components/ui";
import { ProductDetail, ComponentFile, ProductComponent, ProductItem, PartnerTreeNode } from "@/types/downloadHub";
import { findProductById, fetchPartnerShareFolder } from "@/data/downloadHub/fetchers";
import { useUserSession } from "@/hooks/useUserSession";
import { isCustomerAccount } from "@/lib/accountRole";
import { BACKEND_USER_SESSION_KEY } from "@/config/constants";

const ARTIFACTORY_BASE_URL =
  process.env.NEXT_PUBLIC_ARTIFACTORY_BASE_URL ||
  "https://atlasportal.jfrog.io/artifactory/pr-artifacts-prod";

const MIPS_ARTIFACTORY_BASE_URL =
  process.env.NEXT_PUBLIC_MIPS_ARTIFACTORY_BASE_URL ||
  "https://atlasportal.jfrog.io/artifactory/pp-artifacts-prod";

// Map component descriptions, falling back to dynamic descriptions

// Map file types, sizes, and release dates based on filename
const getFileMeta = (filename: string) => {
  const lower = filename.toLowerCase();
  const ext = lower.split(".").pop() || "";

  let size = "12.5 MB";
  let date = "Jun 14 2024";
  let type = "File";

  // Determine type based on file extension / name patterns FIRST
  if (["zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar"].includes(ext)) {
    type = "Archive";
  } else if (["spf", "cfg", "conf", "ini", "yaml", "yml", "json", "xml", "toml"].includes(ext)) {
    type = "Config";
  } else if (["pdf", "txt", "html", "htm", "doc", "docx", "md"].includes(ext) || lower.includes("manual") || lower.includes("guide") || lower.includes("readme")) {
    type = "Docs";
  } else if (["lib", "dll", "so", "a", "dylib"].includes(ext)) {
    type = "Library";
  } else if (["exe", "msi", "run", "sh", "bin"].includes(ext) || lower.includes("install") || lower.includes("setup")) {
    type = "Installer";
  } else if (["md5sum", "sha256", "md5", "sig", "asc", "checksum", "dat", "log"].includes(ext)) {
    type = "File";
  } else {
    type = "File";
  }

  // Size and Date generation
  if (lower.includes("linux64")) {
    size = "1.24 GB";
    date = "Jun 14 2024";
  } else if (lower.includes("win64")) {
    size = "1.18 GB";
    date = "Jun 14 2024";
  } else {
    let hash = 0;
    for (let i = 0; i < filename.length; i++) {
      hash = filename.charCodeAt(i) + ((hash << 5) - hash);
    }
    const sizeMB = Math.abs(hash % 900) + 10;
    size = sizeMB > 500 ? `${(sizeMB / 1000).toFixed(2)} GB` : `${sizeMB} MB`;
    const year = 2024 - Math.abs(hash % 2);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const month = months[Math.abs(hash % 12)];
    const day = Math.abs(hash % 28) + 1;
    date = `${month} ${day} ${year}`;
  }

  return { size, date, type };
};

const formatPostedDate = (rawDate?: string) => {
  if (!rawDate) return "";
  try {
    const trimmed = rawDate.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      const num = Number(trimmed);
      const ms = trimmed.length === 10 ? num * 1000 : num;
      const d = new Date(ms);
      if (!isNaN(d.getTime())) {
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        return `${months[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`;
      }
    }
    const isoStr = trimmed.includes(" ") ? trimmed.replace(" ", "T") : trimmed;
    const d = new Date(isoStr);
    if (!isNaN(d.getTime())) {
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const month = months[d.getMonth()];
      const day = d.getDate();
      const year = d.getFullYear();
      return `${month} ${day} ${year}`;
    }
  } catch {
    // fallback
  }
  return rawDate.split(" ")[0] || rawDate;
};

// Returns a Badge variant for file type
const getTypeBadgeVariant = (type: string): "violet-light" | "neutral" | "blue-light" | "teal-light" | "amber-light" | "info-light" => {
  switch (type) {
    case "Docs": return "violet-light";
    case "Archive": return "blue-light";
    case "Config": return "teal-light";
    case "Library": return "amber-light";
    case "File": return "info-light";
    default: return "neutral";       // Installer + unknown
  }
};
const getTypeIconInfo = (type: string) => {
  switch (type) {
    case "Archive":
      return { icon: Archive, color: "text-accent-blue" };
    case "Docs":
      return { icon: FileText, color: "text-accent-violet" };
    case "Config":
      return { icon: FileCog, color: "text-accent-teal" };
    case "Library":
      return { icon: Binary, color: "text-accent-pink" };
    case "File":
      return { icon: File, color: "text-status-info" };
    case "Installer":
    default:
      return { icon: Package, color: "text-brand-primary" };
  }
};

/**
 * Palette drawn from tailwind.config accent + status + brand tokens.
 * Each entry is { color (icon tint), bgColor (badge background) }.
 */
const ICON_COLORS: { color: string; bgColor: string }[] = [
  { color: "text-brand-primary", bgColor: "bg-brand-primary/10" },   // orange  (#FF6012)
  { color: "text-accent-blue", bgColor: "bg-accent-blue/10" },     // blue    (#009CDE)
  { color: "text-accent-teal", bgColor: "bg-accent-teal/10" },     // teal    (#00CFB4)
  { color: "text-accent-violet", bgColor: "bg-accent-violet/10" },   // violet  (#AC4FC6)
  { color: "text-accent-pink", bgColor: "bg-accent-pink/10" },     // pink    (#E10098)
  { color: "text-status-success", bgColor: "bg-status-success/10" },  // green   (#8AC054)
  { color: "text-status-info", bgColor: "bg-status-info/10" },     // info    (#4B89DA)
  { color: "text-status-warning", bgColor: "bg-status-warning/10" },  // amber   (#F5BA45)
];

/** Deterministic colour picker — stable across re-renders, unique per name. */
const getIconColors = (name: string) => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return ICON_COLORS[hash % ICON_COLORS.length];
};

interface ParsedVersion {
  prefix?: string;
  year?: number;
  month?: number;
  major?: number;
  minor?: number;
  patch?: number;
  sp: number;
  revision: number;
  subRevision: number;
  letterPatch: string;
  qualifier: string;
  isDateVersion: boolean;
  isSemver: boolean;
  raw: string;
}

const parseVersionString = (versionStr: string): ParsedVersion => {
  const v = (versionStr || "").trim();

  // 1. Date-based pattern: [Prefix-]YYYY.MM or [Prefix]YYYY.MM or YYYY.MM or YYYY_MM
  // e.g., "O-2018.09-SP3-2.1auth", "O-2018.09-2.auth", "X-2025.06-SP2-1", "L-2016.03-SP3-1a.auth"
  const dateMatch = v.match(/^(?:([A-Za-z]+)-?)?(\d{4})[._](\d{1,2})(.*)$/i);
  if (dateMatch) {
    const prefix = (dateMatch[1] || "").toUpperCase();
    const year = parseInt(dateMatch[2], 10);
    const month = parseInt(dateMatch[3], 10);
    const rest = (dateMatch[4] || "").trim();

    let sp = 0;
    let afterSp = rest;

    // Check for SP pattern: e.g. -SP3, _SP2, SP1
    const spMatch = rest.match(/^[-._\s]*sp(\d+)(.*)$/i);
    if (spMatch) {
      sp = parseInt(spMatch[1], 10) || 0;
      afterSp = spMatch[2] || "";
    }

    // Now parse revision/subRevision/letterPatch/qualifier from afterSp
    const cleanAfter = afterSp.replace(/^[-._\s]+/, "");

    let revision = 0;
    let subRevision = 0;
    let letterPatch = "";
    let qualifier = "";

    if (cleanAfter.length > 0) {
      // Pattern: starts with digits e.g. "2.1auth", "2.auth", "1a.auth", "2-1", "1", "2"
      const revMatch = cleanAfter.match(/^(\d+)(?:\.(\d+))?([a-zA-Z])?(?:[-._\s]*([a-zA-Z0-9_.-]+))?$/);
      if (revMatch) {
        revision = parseInt(revMatch[1], 10) || 0;
        subRevision = revMatch[2] ? parseInt(revMatch[2], 10) || 0 : 0;
        letterPatch = revMatch[3] || "";
        qualifier = (revMatch[4] || "").replace(/^[._-]+/, "").toLowerCase();
      } else {
        // Qualifier only e.g. "auth", "patch1"
        qualifier = cleanAfter.replace(/^[._-]+/, "").toLowerCase();
      }
    }

    return {
      prefix,
      year,
      month,
      sp,
      revision,
      subRevision,
      letterPatch,
      qualifier,
      isDateVersion: true,
      isSemver: false,
      raw: v,
    };
  }

  // 2. Semver pattern: e.g. "v1.2.3-beta", "2.1.0.auth", "1.2"
  const semverMatch = v.match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-._\s]*sp(\d+))?(?:[-._\s]*(\d+))?(?:([a-zA-Z]))?(?:[-._\s]*([a-zA-Z0-9_.-]+))?$/i);
  if (semverMatch) {
    const major = parseInt(semverMatch[1], 10) || 0;
    const minor = semverMatch[2] ? parseInt(semverMatch[2], 10) || 0 : 0;
    const patch = semverMatch[3] ? parseInt(semverMatch[3], 10) || 0 : 0;
    const sp = semverMatch[4] ? parseInt(semverMatch[4], 10) || 0 : 0;
    const revision = semverMatch[5] ? parseInt(semverMatch[5], 10) || 0 : 0;
    const letterPatch = semverMatch[6] || "";
    const qualifier = (semverMatch[7] || "").replace(/^[._-]+/, "").toLowerCase();

    return {
      major,
      minor,
      patch,
      sp,
      revision,
      subRevision: 0,
      letterPatch,
      qualifier,
      isDateVersion: false,
      isSemver: true,
      raw: v,
    };
  }

  return {
    sp: 0,
    revision: 0,
    subRevision: 0,
    letterPatch: "",
    qualifier: v.toLowerCase(),
    isDateVersion: false,
    isSemver: false,
    raw: v,
  };
};

export const compareFolderVersions = (
  folderA: { version?: string; files?: any[] },
  folderB: { version?: string; files?: any[] },
): number => {
  const vA = folderA.version || "";
  const vB = folderB.version || "";

  const pA = parseVersionString(vA);
  const pB = parseVersionString(vB);

  // Both date-based versions
  if (pA.isDateVersion && pB.isDateVersion) {
    if (pA.year !== pB.year) {
      return (pA.year || 0) - (pB.year || 0);
    }
    if (pA.month !== pB.month) {
      return (pA.month || 0) - (pB.month || 0);
    }
    if (pA.sp !== pB.sp) {
      return pA.sp - pB.sp;
    }
    if (pA.revision !== pB.revision) {
      return pA.revision - pB.revision;
    }
    if (pA.subRevision !== pB.subRevision) {
      return pA.subRevision - pB.subRevision;
    }
    if (pA.letterPatch !== pB.letterPatch) {
      if (pA.letterPatch && !pB.letterPatch) return 1;
      if (!pA.letterPatch && pB.letterPatch) return -1;
      return pA.letterPatch.localeCompare(pB.letterPatch);
    }
    if (pA.qualifier !== pB.qualifier) {
      return pA.qualifier.localeCompare(pB.qualifier);
    }
    return vA.localeCompare(vB, undefined, { numeric: true, sensitivity: "base" });
  }

  if (pA.isDateVersion && !pB.isDateVersion) return 1;
  if (!pA.isDateVersion && pB.isDateVersion) return -1;

  // Both semver versions
  if (pA.isSemver && pB.isSemver) {
    if (pA.major !== pB.major) {
      return (pA.major || 0) - (pB.major || 0);
    }
    if (pA.minor !== pB.minor) {
      return (pA.minor || 0) - (pB.minor || 0);
    }
    if (pA.patch !== pB.patch) {
      return (pA.patch || 0) - (pB.patch || 0);
    }
    if (pA.sp !== pB.sp) {
      return pA.sp - pB.sp;
    }
    if (pA.revision !== pB.revision) {
      return pA.revision - pB.revision;
    }
    if (pA.subRevision !== pB.subRevision) {
      return pA.subRevision - pB.subRevision;
    }
    if (pA.letterPatch !== pB.letterPatch) {
      if (pA.letterPatch && !pB.letterPatch) return 1;
      if (!pA.letterPatch && pB.letterPatch) return -1;
      return pA.letterPatch.localeCompare(pB.letterPatch);
    }
    if (pA.qualifier !== pB.qualifier) {
      return pA.qualifier.localeCompare(pB.qualifier);
    }
    return vA.localeCompare(vB, undefined, { numeric: true, sensitivity: "base" });
  }

  // Fallback: derive from newest file date if available
  const getFileDateTs = (folder: { files?: any[] }) => {
    const files = folder.files || [];
    let maxTs = 0;
    for (const f of files) {
      if (f && typeof f.name === "string") {
        const meta = getFileMeta(f.name);
        const ts = new Date(meta.date).getTime();
        if (!isNaN(ts) && ts > maxTs) maxTs = ts;
      }
    }
    return maxTs;
  };

  const tsA = getFileDateTs(folderA);
  const tsB = getFileDateTs(folderB);
  if (tsA !== tsB && tsA > 0 && tsB > 0) {
    return tsA - tsB;
  }

  return vA.localeCompare(vB, undefined, { numeric: true, sensitivity: "base" });
};

const isLicenseUpgradePatch = (version?: string): boolean => {
  const v = (version || "").toLowerCase().trim();
  return v.includes("license upgrade patch") || v.includes("license upgrade");
};

const isVersionedPackage = (comp: ProductComponent) => {
  const name = comp.componentName.toLowerCase();
  if (
    name.includes("license utilities") ||
    name.includes("lmd") ||
    name.includes("utility") ||
    name.includes("utilities")
  ) {
    return false;
  }

  const folders = comp.folders || [];
  const hasPlatformFolder = folders.some((f) => {
    const v = (f.version || "").toLowerCase().trim();
    return (
      v === "linux" ||
      v === "windows" ||
      v === "win64" ||
      v === "linux64" ||
      v === "common" ||
      v === "all" ||
      v === "doc" ||
      v === "docs"
    );
  });

  if (hasPlatformFolder) return false;

  const hasYearVersion = folders.some((f) => {
    const v = f.version || "";
    return /(?:[A-Za-z]+-?)?\d{4}[._]\d{1,2}|v\d+|\d+\.\d+/i.test(v);
  });

  return !isPartnerSharePackage(comp) && hasYearVersion;
};

export const isPartnerSharePackage = (c: ProductComponent) => {
  return Boolean(
    c.isPartnerShare ||
    c.componentName.trim().toLowerCase() === "partner share folder" ||
    c.componentName.toLowerCase().includes("partner share")
  );
};

export const hasComponentFiles = (c: ProductComponent) => {
  if (c.isLoading) return true;
  if (isPartnerSharePackage(c)) {
    const count =
      c.totalCount ??
      (c.folders?.reduce((acc, f) => acc + (f.files?.length || 0), 0) || 0);
    const hasTreeFiles =
      c.partnerTree &&
      ((c.partnerTree.files && c.partnerTree.files.length > 0) ||
        (c.partnerTree.subfolders && c.partnerTree.subfolders.length > 0));
    return count > 0 || Boolean(hasTreeFiles);
  }
  return (
    Array.isArray(c.folders) &&
    c.folders.some((f) => Array.isArray(f.files) && f.files.length > 0)
  );
};

export function ProductDetailCard({
  product,
  isMips: isMipsProp,
  isCustomer: isCustomerProp,
}: {
  product: ProductDetail;
  isMips?: boolean;
  isCustomer?: boolean;
}) {
  const { user } = useUserSession();

  // Partner Share Folder should be visible to isCustomer only
  const isCustomer = Boolean(
    isCustomerProp ??
    product.isCustomer ??
    (user?.accountType ? isCustomerAccount(user.accountType) : undefined) ??
    (() => {
      if (typeof window !== "undefined") {
        try {
          const stored = sessionStorage.getItem(BACKEND_USER_SESSION_KEY);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed?.accountType) return isCustomerAccount(parsed.accountType);
          }
        } catch { }
      }
      return false;
    })()
  );

  const rawComponents = Array.isArray(product.components) ? product.components : [];
  const components = isCustomer
    ? rawComponents
    : rawComponents.filter((c) => !isPartnerSharePackage(c));

  const nonEmptyComponents = components.filter(hasComponentFiles);

  const isMips = Boolean(
    isMipsProp ??
    product.isMips ??
    (
      Boolean(product.mipsProducts && product.mipsProducts.length > 0) ||
      (
        nonEmptyComponents.some(
          (c) =>
            c.componentName.toLowerCase().includes("mips") ||
            c.componentName.toLowerCase().includes("riscv") ||
            c.componentName.toLowerCase().includes("mti") ||
            c.productCodes?.some((code) => code.toLowerCase().includes("mips")),
        ) &&
        !nonEmptyComponents.some(
          (c) =>
            c.componentName.toLowerCase().includes("scl") ||
            c.componentName.toLowerCase().includes("synopsys license utilities"),
        )
      )
    )
  );

  const rawProductsList =
    product.mipsProducts && product.mipsProducts.length > 0
      ? product.mipsProducts
      : product.name && nonEmptyComponents.length > 0
        ? [
          {
            productId: product.productId,
            name: product.name,
            productLine: "MIPS Products",
            productFamily: "MIPS Packages",
          },
        ]
        : [];

  const productCacheRef = useRef<Map<string, ProductDetail>>(
    new Map([
      [product.productId || product.name, product],
      ...(product.productId ? [[product.productId, product] as [string, ProductDetail]] : []),
      ...(product.name ? [[product.name, product] as [string, ProductDetail]] : []),
    ])
  );

  const [activeProductDetail, setActiveProductDetail] = useState<ProductDetail>(product);
  const [isLoadingProduct, setIsLoadingProduct] = useState(false);
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const { showToast } = useToast();

  const isProductNonEmpty = (p: ProductItem) => {
    if (p.componentCount === 0) return false;
    if (Array.isArray(p.components) && p.components.length === 0) return false;
    const cacheKey = p.productId || p.name;
    const cached =
      productCacheRef.current.get(cacheKey) ||
      (p.productId ? productCacheRef.current.get(p.productId) : undefined) ||
      (p.name ? productCacheRef.current.get(p.name) : undefined);
    if (cached) {
      return (cached.components || []).some(
        (c) =>
          Array.isArray(c.folders) &&
          c.folders.some((f) => Array.isArray(f.files) && f.files.length > 0)
      );
    }
    // If this product matches the current active product detail, check activeProductDetail
    if (
      p.productId === activeProductDetail?.productId ||
      p.name === activeProductDetail?.name ||
      p.productId === product.productId ||
      p.name === product.name
    ) {
      return (activeProductDetail?.components || product.components || []).some(
        (c) =>
          Array.isArray(c.folders) &&
          c.folders.some((f) => Array.isArray(f.files) && f.files.length > 0)
      );
    }
    // If rawProductsList has only 1 product and activeProductDetail has 0 components
    if (
      rawProductsList.length === 1 &&
      (!activeProductDetail?.components || activeProductDetail.components.length === 0) &&
      (!product.components || product.components.length === 0)
    ) {
      return false;
    }
    return true;
  };

  const productsList = rawProductsList.filter(isProductNonEmpty);

  // ── MIPS Mode State ──
  const [selectedProductItem, setSelectedProductItem] = useState<ProductItem | null>(() => {
    if (productsList.length > 0) {
      const found = productsList.find(
        (p) => p.productId === product.productId || p.name === product.name
      );
      return found || productsList[0];
    }
    return null;
  });

  useEffect(() => {
    setActiveProductDetail(product);
    if (product.productId || product.name) {
      productCacheRef.current.set(product.productId || product.name, product);
      if (product.productId) productCacheRef.current.set(product.productId, product);
      if (product.name) productCacheRef.current.set(product.name, product);
    }
    if (productsList.length > 0) {
      const found = productsList.find(
        (p) => p.productId === product.productId || p.name === product.name
      );
      setSelectedProductItem(found || productsList[0]);
    } else {
      setSelectedProductItem(null);
    }
  }, [product, productsList.length]);

  useEffect(() => {
    if (isMips && productsList.length > 0) {
      const isCurrentValid = productsList.some(
        (p) => p.productId === selectedProductItem?.productId || p.name === selectedProductItem?.name
      );
      if (!isCurrentValid) {
        handleSelectProduct(productsList[0]);
      }
    }
  }, [isMips, productsList.length]);

  // Check if Partner Share Folder exists in Artifactory for Pyrenees group sites
  useEffect(() => {
    if (isMips || !isCustomer || !product.productId) return;
    const hasPartner = (activeProductDetail.components || []).some(
      (c) => Boolean(c.isPartnerShare || c.componentName.toLowerCase().includes("partner share"))
    );
    if (hasPartner) return;

    let isMounted = true;
    const controller = new AbortController();

    fetchPartnerShareFolder(product.productId, controller.signal)
      .then((share) => {
        if (!isMounted || !share || !share.exists || (share.totalCount ?? 0) === 0) return;
        const partnerComp: ProductComponent = {
          componentName: "Partner Share Folder",
          productCodes: ["PARTNER-SHARE"],
          folders: share.folders || [],
          isPartnerShare: true,
          partnerTree: share.tree,
          partnerGroupName: share.groupName,
          totalCount: share.totalCount,
        };
        setActiveProductDetail((prev) => {
          if (
            (prev.components || []).some(
              (c) => Boolean(c.isPartnerShare || c.componentName.toLowerCase().includes("partner share"))
            )
          ) {
            return prev;
          }
          return {
            ...prev,
            components: [...(prev.components || []), partnerComp],
            partnerShare: share,
          };
        });
      })
      .catch(() => { });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [product.productId, isMips, isCustomer, activeProductDetail.components]);

  const handleSelectProduct = async (prod: ProductItem) => {
    if (
      selectedProductItem?.productId === prod.productId &&
      activeProductDetail.productId === prod.productId &&
      activeProductDetail.components &&
      activeProductDetail.components.length > 0
    ) {
      return;
    }
    setSelectedProductItem(prod);
    const cacheKey = prod.productId || prod.name;
    const cached = productCacheRef.current.get(cacheKey);
    const cachedHasDates = cached?.components?.some(
      (c) =>
        c.deliverablePostedDate ||
        c.date ||
        c.folders?.some((f) => f.deliverablePostedDate || f.date),
    );
    if (cached && cachedHasDates) {
      setActiveProductDetail(cached);
      return;
    }

    setIsLoadingProduct(true);
    try {
      const detail = await findProductById(prod.productId);
      // Preserve all parent product fields — only update components from
      // the fetched sub-product.
      const enrichedDetail: ProductDetail = {
        ...product,
        name: prod.name || detail.name || product.name,
        productId: prod.productId || detail.productId || product.productId,
        components: detail.components,
        isMips: true,
        mipsProducts: product.mipsProducts,
      };
      productCacheRef.current.set(cacheKey, enrichedDetail);
      setActiveProductDetail(enrichedDetail);
    } catch {
      showToast("Failed to load product components", "error");
    } finally {
      setIsLoadingProduct(false);
    }
  };

  // State to track currently selected package
  const [selectedPackageName, setSelectedPackageName] = useState<string | null>(null);

  // State to track package search query
  const [packageSearchQuery, setPackageSearchQuery] = useState("");

  // State to track collapsible sections expansion (expanded by default at page load)
  const [isMipsExpanded, setIsMipsExpanded] = useState(true);
  const [isLegacyExpanded, setIsLegacyExpanded] = useState(true);
  const [isPartnerExpanded, setIsPartnerExpanded] = useState(true);

  // Helper to extract or fallback product codes for a component
  const getComponentProductCodes = (c: ProductComponent): string[] => {
    const codes = new Set<string>();
    if (Array.isArray(c.productCodes)) {
      c.productCodes.forEach((code) => {
        if (code) codes.add(code.trim());
      });
    }

    // Only apply fallback mappings if product codes are genuinely unavailable from FNO entitlement data
    if (codes.size === 0) {
      const name = c.componentName.trim().toLowerCase();
      // Known package name to product code mapping fallback
      if (name === "asip_designer" || name === "asip designer") {
        codes.add("A434-1");
      } else if (name.includes("mips license utilities") || name.includes("mipslmd")) {
        codes.add("MIPSLMD-1");
      } else if (
        name.includes("scl") ||
        name.includes("synopsys license utilities") ||
        name === "asip_designer_scl" ||
        name === "asip_programmer_scl"
      ) {
        codes.add("SNYPS-0");
      } else if (name.includes("cronus") || name.includes("bosch") || name.includes("audio_subsystem") || name.includes("arc_audio")) {
        codes.add("9542-0");
      }
    }

    return Array.from(codes);
  };

  const isMipsLicensingPackage = (c: ProductComponent) => {
    if (isPartnerSharePackage(c)) return false;
    const name = c.componentName.trim().toLowerCase();
    if (name.includes("scl") || name.includes("synopsys license utilities")) return false;
    if (name.includes("mips license utilities") || name.includes("mipslmd")) return true;
    const codes = getComponentProductCodes(c);
    if (codes.some((code) => code.endsWith("-1"))) return true;
    return name.endsWith("-1") || (c.folders || []).some((f) => f.version && f.version.trim().endsWith("-1"));
  };

  const isLegacyLicensingPackage = (c: ProductComponent) => {
    if (isPartnerSharePackage(c)) return false;
    if (isMipsLicensingPackage(c)) return false;
    const name = c.componentName.trim().toLowerCase();
    if (name.includes("scl") || name.includes("synopsys license utilities")) return true;
    const codes = getComponentProductCodes(c);
    if (codes.some((code) => code.endsWith("-0"))) return true;
    return name.endsWith("-0") || (c.folders || []).some((f) => f.version && f.version.trim().endsWith("-0"));
  };

  const filteredComponents = nonEmptyComponents.filter((c) =>
    c.componentName.toLowerCase().includes(packageSearchQuery.toLowerCase())
  );

  const comparePackageNames = (a: ProductComponent, b: ProductComponent) => {
    const aUtil = a.componentName.toLowerCase().includes("license utilities");
    const bUtil = b.componentName.toLowerCase().includes("license utilities");
    if (aUtil && !bUtil) return 1;
    if (!aUtil && bUtil) return -1;
    return a.componentName.localeCompare(b.componentName, undefined, { sensitivity: "base" });
  };

  const totalMipsComponents = !isMips
    ? nonEmptyComponents.filter((c) => isMipsLicensingPackage(c))
    : [];

  const totalLegacyComponents = !isMips
    ? nonEmptyComponents.filter((c) => isLegacyLicensingPackage(c))
    : [];

  const hasDash1Product = totalMipsComponents.length > 0;
  const hasDash0Product = totalLegacyComponents.length > 0;

  const partnerShareComponent = !isMips && isCustomer
    ? (activeProductDetail.components || nonEmptyComponents).find(isPartnerSharePackage)
    : undefined;

  const partnerShareCount =
    partnerShareComponent?.totalCount ??
    (partnerShareComponent?.folders?.reduce((acc, f) => acc + (f.files?.length || 0), 0) || 0);

  const hasPartnerShareFiles =
    partnerShareComponent &&
    (partnerShareCount > 0 ||
      Boolean(
        partnerShareComponent.partnerTree &&
        ((partnerShareComponent.partnerTree.files && partnerShareComponent.partnerTree.files.length > 0) ||
          (partnerShareComponent.partnerTree.subfolders && partnerShareComponent.partnerTree.subfolders.length > 0))
      ));

  const filteredPartnerShare = partnerShareComponent && hasPartnerShareFiles && (
    packageSearchQuery.trim().length === 0 ||
    partnerShareComponent.componentName.toLowerCase().includes(packageSearchQuery.toLowerCase())
  ) ? partnerShareComponent : undefined;

  const mipsComponents = !isMips && hasDash1Product
    ? filteredComponents
      .filter((c) => isMipsLicensingPackage(c))
      .sort(comparePackageNames)
    : [];

  const legacyComponents = !isMips && hasDash0Product
    ? filteredComponents
      .filter((c) => isLegacyLicensingPackage(c))
      .sort(comparePackageNames)
    : [];

  const otherComponents = !isMips
    ? filteredComponents
      .filter((c) => !isMipsLicensingPackage(c) && !isLegacyLicensingPackage(c) && !isPartnerSharePackage(c))
      .sort((a, b) => a.componentName.localeCompare(b.componentName, undefined, { sensitivity: "base" }))
    : filteredComponents
      .sort((a, b) => a.componentName.localeCompare(b.componentName, undefined, { sensitivity: "base" }));

  const availableComponents = [
    ...(hasDash1Product ? mipsComponents : []),
    ...(hasDash0Product ? legacyComponents : []),
    ...(filteredPartnerShare ? [filteredPartnerShare] : []),
    ...otherComponents,
  ];

  // Active component defaults to first package if none selected or invalid
  const activeComponent =
    (selectedPackageName && availableComponents.find((c) => c.componentName === selectedPackageName)) ||
    (!isMips && hasDash1Product ? mipsComponents[0] : undefined) ||
    (!isMips && hasDash0Product ? legacyComponents[0] : undefined) ||
    filteredPartnerShare ||
    otherComponents[0] ||
    (isMips ? nonEmptyComponents[0] : undefined);

  const renderPackageButton = (
    comp: ProductComponent,
    category: "mips" | "legacy" | "partner" | "other",
  ) => {
    const isSelected = comp.componentName === activeComponent?.componentName;

    return (
      <button
        key={comp.componentName}
        type="button"
        onClick={() => setSelectedPackageName(comp.componentName)}
        className={`w-full group text-left flex items-center justify-between gap-3 p-3 text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${isSelected
          ? "bg-brand-primary/10 text-brand-primary font-semibold"
          : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50/80 dark:hover:bg-neutral-800/50 bg-card"
          }`}
        role="option"
        aria-selected={isSelected}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {category === "mips" && (
            <div className="w-6 h-6 rounded-lg bg-blue-50/80 dark:bg-blue-900/30 border border-blue-100 dark:border-blue-800/60 flex items-center justify-center shrink-0">
              <Box className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
          )}
          {category === "legacy" && (
            <div className="w-6 h-6 rounded-lg bg-emerald-50/80 dark:bg-emerald-900/30 border border-emerald-100 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
              <Box className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
          )}
          {category === "partner" && (
            <div className="w-6 h-6 rounded-lg bg-blue-50/80 dark:bg-blue-900/30 border border-blue-100 dark:border-blue-800/60 flex items-center justify-center shrink-0">
              <Folder className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
          )}
          {category === "other" && (() => {
            const { color, bgColor } = getIconColors(comp.componentName);
            return (
              <div className={`w-6 h-6 rounded-lg ${bgColor} border border-border flex items-center justify-center shrink-0`}>
                <Package className={`w-4 h-4 ${color}`} />
              </div>
            );
          })()}
          <span
            className={`truncate text-sm ${isSelected
              ? "font-medium text-brand-primary"
              : "font-normal text-neutral-700 group-hover:text-neutral-900"
              }`}
            title={comp.componentName}
          >
            {comp.componentName}
          </span>
        </div>
        <ChevronRight
          className={`w-4 h-4 shrink-0 transition-colors ${isSelected ? "text-brand-primary" : "text-neutral-400 group-hover:text-neutral-900"
            }`}
          aria-hidden="true"
        />
      </button>
    );
  };

  const renderFileTable = (files: ComponentFile[], componentDate?: string) => {
    // Use pp-artifacts-prod only for dedicated MIPS product views (isMips=true).
    // All Pyrenees group packages — including MIPS License Utilities, ARC EM processor, etc. — use pr-artifacts-prod.
    const baseUrl = isMips
      ? MIPS_ARTIFACTORY_BASE_URL
      : ARTIFACTORY_BASE_URL;

    const parseMs = (dStr?: string): number => {
      if (!dStr) return 0;
      const trimmed = dStr.trim();
      if (/^\d{10,13}$/.test(trimmed)) {
        const num = Number(trimmed);
        return trimmed.length === 10 ? num * 1000 : num;
      }
      const clean = trimmed.includes(" ") ? trimmed.replace(" ", "T") : trimmed;
      const ms = new Date(clean).getTime();
      return isNaN(ms) ? 0 : ms;
    };

    const tableData = files
      .map((file) => {
        const fileUrl = file.url || "";
        let href = fileUrl;
        if (href.includes("pr-partner-generic-prod-local")) {
          href = href
            .replace("artifactory.mips.com", "atlasportal.jfrog.io")
            .replace("pr-partner-generic-prod-local", "pr-partner-generic-prod-remote");
        }
        if (!href.startsWith("http://") && !href.startsWith("https://")) {
          if (href.startsWith("/artifactory/")) {
            href = `https://atlasportal.jfrog.io${href}`;
          } else if (href.startsWith("/pp-artifacts-prod/")) {
            // MIPS download path
            href = `https://atlasportal.jfrog.io/artifactory${href}`;
          } else if (href.startsWith("/pr-artifacts-prod/")) {
            // Pyrenees download path
            href = `https://atlasportal.jfrog.io/artifactory${href}`;
          } else if (href.startsWith("/pr-partner-generic-prod-remote/")) {
            // Partner share download path
            href = `https://atlasportal.jfrog.io/artifactory${href}`;
          } else {
            const cleanBase = baseUrl.replace(/\/+$/, "");
            const cleanUrl = href.startsWith("/") ? href : `/${href}`;
            href = `${cleanBase}${cleanUrl}`;
          }
        }
        const meta = getFileMeta(file.name);
        // Map DynamoDB DeliverablePostedDate for MIPS
        const rawDate = file.deliverablePostedDate || file.date || componentDate;
        const displayDate = rawDate ? formatPostedDate(rawDate) : (isMips ? "" : meta.date);
        return { file, href, meta, displayDate, rawDate };
      })
      .sort((a, b) => {
        const timeA = parseMs(a.rawDate);
        const timeB = parseMs(b.rawDate);
        if (timeA !== timeB) {
          return timeB - timeA; // newest first
        }
        return a.file.name.localeCompare(b.file.name, undefined, { numeric: true, sensitivity: "base" });
      });

    if (tableData.length === 0) {
      return (
        <div className="px-4 py-4">
          <Text size="sm" variant="muted" italic>
            No files available
          </Text>
        </div>
      );
    }

    return (
      <Table className="block sm:table">
        <THead className="hidden sm:table-header-group">
          <TR>
            <TH style={{ width: "420px" }}>File</TH>
            <TH className="text-center" style={{ width: "100px" }}>Type</TH>
            {isMips && <TH className="text-center" style={{ width: "130px" }}>Date</TH>}
            <TH className="text-left" />
          </TR>
        </THead>
        <TBody className="block sm:table-row-group divide-neutral-10">
          {tableData.map((row, rowIdx) => {
            const { icon: Icon, color: iconColor } = getTypeIconInfo(row.meta.type);
            return (
              <TR key={rowIdx} className="flex flex-col sm:table-row border-b border-neutral-10 last:border-0 sm:border-b p-4 sm:p-0 gap-2 sm:gap-0">
                <TD className="block sm:table-cell !p-0 sm:!p-4 sm:!py-2 border-none">
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-5 h-5 shrink-0 ${iconColor}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <Text size="sm" color="neutral-900" weight="normal" truncate className="block" title={row.file.name}>
                        {row.file.name}
                      </Text>
                    </div>
                  </div>
                </TD>
                <TD className="block sm:table-cell text-left sm:text-center !p-0 sm:!p-4 sm:!py-2 !pl-[32px] sm:pl-4 border-none">
                  <Badge variant={getTypeBadgeVariant(row.meta.type)} size="xs" uppercase>
                    {row.meta.type}
                  </Badge>
                </TD>
                {isMips && (
                  <TD className="block sm:table-cell text-left sm:text-center !p-0 sm:!p-4 sm:!py-2 !pl-[32px] sm:pl-4 border-none">
                    <span className="text-xs text-neutral-600 dark:text-neutral-400 font-medium whitespace-nowrap">
                      {row.displayDate || "—"}
                    </span>
                  </TD>
                )}
                <TD className="block sm:table-cell text-left sm:text-left !p-0 sm:!p-4 sm:!py-2 !pl-[32px] sm:pl-4 border-none">
                  <a
                    href={row.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 bg-brand-primary text-white hover:opacity-90 transition-all px-3 py-1.5 rounded-lg text-xs font-bold shadow-sm active:scale-95 select-none w-auto self-start sm:self-auto"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                    <span className="sr-only">{row.file.name}</span>
                    <ExternalLink className="hidden" aria-hidden="true" />
                  </a>
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    );
  };

  if (isMips) {
    if (productsList.length === 0) {
      if (product.isStreaming) {
        return (
          <div className="flex-1 min-w-0 w-full">
            <Card className="p-12 text-center flex flex-col items-center justify-center gap-3 bg-card shadow-xs">
              <Loader2 className="w-7 h-7 animate-spin text-brand-primary" />
              <Heading level={4} className="font-semibold text-neutral-900 dark:text-neutral-100">
                Discovering MIPS Products...
              </Heading>
              <Text size="sm" variant="muted">
                Resolving software products and components for this site in real time.
              </Text>
            </Card>
          </div>
        );
      }
      return (
        <Empty
          icon={Package}
          heading="No Downloads Available"
          message="No products or components available for this site."
        />
      );
    }

    const filteredProducts = productsList.filter(
      (p) =>
        p.name.toLowerCase().includes(productSearchQuery.toLowerCase()) ||
        p.productId.toLowerCase().includes(productSearchQuery.toLowerCase()),
    );

    // Sort component cards by real DynamoDB deliverablePostedDate descending (newest first)
    const getComponentSortDate = (comp: ProductComponent) => {
      const parseMs = (dStr?: string): number => {
        if (!dStr) return 0;
        const trimmed = dStr.trim();
        if (/^\d{10,13}$/.test(trimmed)) {
          const num = Number(trimmed);
          return trimmed.length === 10 ? num * 1000 : num;
        }
        const clean = trimmed.includes(" ") ? trimmed.replace(" ", "T") : trimmed;
        const ms = new Date(clean).getTime();
        return isNaN(ms) ? 0 : ms;
      };

      if (comp.deliverablePostedDate) {
        const ms = parseMs(comp.deliverablePostedDate);
        if (ms > 0) return ms;
      }
      if (comp.date) {
        const ms = parseMs(comp.date);
        if (ms > 0) return ms;
      }
      for (const folder of comp.folders || []) {
        if (folder.deliverablePostedDate || folder.date) {
          const ms = parseMs(folder.deliverablePostedDate || folder.date);
          if (ms > 0) return ms;
        }
        for (const file of folder.files || []) {
          if (file.deliverablePostedDate || file.date) {
            const ms = parseMs(file.deliverablePostedDate || file.date);
            if (ms > 0) return ms;
          }
        }
      }
      return 0;
    };
    const mipsComponentsList = [...(activeProductDetail.components || [])]
      .filter((c) =>
        Array.isArray(c.folders) &&
        c.folders.some((f) => Array.isArray(f.files) && f.files.length > 0)
      )
      .sort(
        (a, b) => getComponentSortDate(b) - getComponentSortDate(a), // descending: newest first
      );

    return (
      <div>
        <h2 className="sr-only">MIPS Products and Components</h2>

        <div className="flex flex-col md:flex-row gap-6 items-start">
          {/* ── Left Product Navigation Sidebar ── */}
          <Card className="w-full md:w-64 lg:w-96 shrink-0 md:sticky md:top-4 overflow-hidden shadow-sm">
            <CardHeader withBorder className="py-3 px-4 bg-neutral-50/60 dark:bg-neutral-800/40 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Box className="w-4 h-4 text-brand-primary" aria-hidden="true" />
                <Text size="sm" weight="bold" color="neutral-900" className="uppercase tracking-wider">
                  Products
                </Text>
              </div>
              <Badge variant="neutral" size="xs">
                {filteredProducts.length}
              </Badge>
            </CardHeader>

            <div className="p-3 border-b border-border bg-neutral-50/30 dark:bg-neutral-800/20">
              <Input
                placeholder="Search products..."
                value={productSearchQuery}
                onChange={(e) => setProductSearchQuery(e.target.value)}
                icon={Search}
                className="h-8 text-xs"
              />
            </div>

            <div
              className="p-2 space-y-1 max-h-[50vh] md:max-h-[calc(100vh-24rem)] overflow-y-auto custom-scrollbar"
              role="listbox"
              aria-label="Products navigation"
            >
              {filteredProducts.length > 0 ? (
                filteredProducts.map((prod) => {
                  const isSelected =
                    prod.productId === selectedProductItem?.productId ||
                    prod.name === selectedProductItem?.name;
                  const { color, bgColor } = getIconColors(prod.name);

                  return (
                    <button
                      key={prod.productId || prod.name}
                      type="button"
                      onClick={() => handleSelectProduct(prod)}
                      className={`w-full group text-left flex items-center justify-between gap-3 p-3 rounded-lg text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${isSelected
                        ? "bg-brand-primary/10 text-brand-primary font-semibold"
                        : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50/80 dark:hover:bg-neutral-800/50 bg-card"
                        }`}
                      role="option"
                      aria-selected={isSelected}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className={`w-6 h-6 rounded-lg ${bgColor} border border-border flex items-center justify-center shrink-0`}>
                          <Package className={`w-3.5 h-3.5 ${color}`} />
                        </div>
                        <span
                          className={`truncate text-sm ${isSelected
                            ? "font-medium text-brand-primary"
                            : "font-normal text-neutral-700 group-hover:text-neutral-900"
                            }`}
                          title={prod.name}
                        >
                          {prod.name}
                        </span>
                      </div>
                      <ChevronRight
                        className={`w-4 h-4 shrink-0 transition-colors ${isSelected ? "text-brand-primary" : "text-neutral-400 group-hover:text-neutral-900"
                          }`}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })
              ) : (
                <div className="p-4 text-center text-xs text-neutral-400 italic">
                  No matching products
                </div>
              )}
            </div>
          </Card>

          {/* ── Right Content Area ── */}
          {isLoadingProduct ? (
            <div className="flex-1 min-w-0 w-full space-y-4">
              <Card className="overflow-hidden p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Skeleton className="w-10 h-10 rounded-xl" />
                    <div className="space-y-2">
                      <Skeleton className="h-5 w-60 rounded-md" />
                      <Skeleton className="h-3.5 w-32 rounded-md" />
                    </div>
                  </div>
                  <Skeleton className="h-6 w-24 rounded-full" />
                </div>
              </Card>
              <Card className="overflow-hidden p-6 space-y-4">
                <Skeleton className="h-6 w-3/4 rounded-md" />
                <Skeleton className="h-20 w-full rounded-lg" />
                <Skeleton className="h-20 w-full rounded-lg" />
              </Card>
            </div>
          ) : (
            <div className="flex-1 min-w-0 w-full space-y-4">
              {/* Product Header (ProductName at the top) */}
              <Card className="overflow-hidden shadow-xs">
                <CardHeader withBorder className="gap-3 py-3 px-4 bg-neutral-50/60 dark:bg-neutral-800/40 flex items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <IconBadge
                      icon={Box}
                      color="text-brand-primary"
                      bgColor="bg-brand-primary/10"
                      className="w-10 h-10 rounded-xl shrink-0 !p-2.5"
                    />
                    <div className="min-w-0">
                      <Heading
                        level={2}
                        color="neutral-900"
                        className="text-base font-bold leading-tight"
                        title={selectedProductItem?.name || activeProductDetail.name}
                      >
                        {selectedProductItem?.name || activeProductDetail.name}
                      </Heading>
                    </div>
                  </div>
                  <Badge variant="neutral" size="sm" className="shrink-0">
                    {mipsComponentsList.length}{" "}
                    {mipsComponentsList.length === 1 ? "component" : "components"}
                  </Badge>
                </CardHeader>
              </Card>

              {/* Components Cards */}
              {mipsComponentsList.length > 0 ? (
                <div className="space-y-4">
                  {mipsComponentsList.map((comp, compIdx) => {
                    const { color: derivedColor, bgColor: derivedBgColor } = getIconColors(
                      comp.componentName,
                    );
                    // Sort folders newest-first: parse version as year or numeric date string
                    const folders = [...(comp.folders || [])].sort((a, b) => {
                      const parseVersion = (v: string) => {
                        // Extract leading 4-digit year if present (e.g. "2026", "2025-Q1", "Jan 2024")
                        const yearMatch = v.match(/(\d{4})/);
                        return yearMatch ? parseInt(yearMatch[1], 10) : 0;
                      };
                      return parseVersion(b.version || "") - parseVersion(a.version || "");
                    });
                    const versionCount = comp.partnerTree
                      ? (comp.partnerTree.subfolders?.length || 0) + (comp.partnerTree.files?.length ? 1 : 0)
                      : folders.length;
                    const compDateRaw =
                      comp.deliverablePostedDate ||
                      comp.date ||
                      folders[0]?.deliverablePostedDate ||
                      folders[0]?.date ||
                      folders[0]?.files?.[0]?.deliverablePostedDate ||
                      folders[0]?.files?.[0]?.date;
                    const compDateFormatted = compDateRaw ? formatPostedDate(compDateRaw) : "";

                    return (
                      <Card key={`${comp.componentName}-${compIdx}`} className="overflow-hidden shadow-xs">
                        <CardHeader withBorder className="gap-3 py-3 px-4 flex flex-col sm:flex-row sm:items-center justify-between">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <IconBadge
                              icon={Box}
                              color={derivedColor}
                              bgColor={derivedBgColor}
                              className="w-8 h-8 rounded-lg shrink-0 !p-2"
                            />
                            <div className="min-w-0">
                              <Heading
                                level={3}
                                color="neutral-900"
                                className="text-sm font-bold leading-tight"
                                title={comp.componentName}
                              >
                                {comp.componentName}
                              </Heading>
                              {compDateFormatted && (
                                <div className="flex items-center gap-1.5 text-xs text-neutral-500 mt-1">
                                  <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" aria-hidden="true" />
                                  <span>Posted: {compDateFormatted}</span>
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                            {compDateFormatted && (
                              <Badge variant="blue-light" size="xs" className="inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                <span>{compDateFormatted}</span>
                              </Badge>
                            )}
                            <Badge variant="neutral" size="xs" className="shrink-0">
                              {versionCount} {versionCount === 1 ? "folder" : "folders"}
                            </Badge>
                          </div>
                        </CardHeader>

                        <div className="divide-y divide-border bg-card">
                          {folders.map((folder, folderIdx) => {
                            const files = (folder?.files || []).filter(
                              (f): f is ComponentFile =>
                                !!f && typeof f.url === "string" && f.url.trim().length > 0,
                            );
                            const folderName = folder.version || "General";

                            return (
                              <details
                                key={`${comp.componentName}:${folderIdx}:${folderName}`}
                                open
                                className="group/folder border-b border-border last:border-b-0"
                              >
                                <summary className="flex items-center justify-between cursor-pointer select-none py-3 px-4 hover:bg-neutral-10 transition-colors [&::-webkit-details-marker]:hidden marker:content-['']">
                                  <div className="flex items-center gap-2">
                                    <ChevronRight
                                      className="h-4 w-4 shrink-0 text-neutral-400 group-open/folder:hidden"
                                      aria-hidden="true"
                                    />
                                    <ChevronDown
                                      className="h-4 w-4 shrink-0 text-neutral-400 hidden group-open/folder:block"
                                      aria-hidden="true"
                                    />
                                    <Folder className={`h-4 w-4 shrink-0 ${derivedColor}`} aria-hidden="true" />
                                    <Text size="sm" color="neutral-900" weight="bold">
                                      {folderName}
                                    </Text>
                                  </div>
                                  <Text size="xs" color="neutral-400" weight="bold">
                                    {files.length} {files.length === 1 ? "file" : "files"}
                                  </Text>
                                </summary>

                                <div className="border-t border-border">
                                  {renderFileTable(
                                    files,
                                    folder.deliverablePostedDate ||
                                    folder.date ||
                                    compDateRaw,
                                  )}
                                </div>
                              </details>
                            );
                          })}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <Card className="p-8 text-center">
                  <Text size="sm" variant="muted" italic>
                    No components available for this product.
                  </Text>
                </Card>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <h2 className="sr-only">Product Details</h2>

      {/* ── 2. Sidebar & Package Content Layout ── */}
      {nonEmptyComponents.length > 0 || Boolean(hasPartnerShareFiles) || Boolean(product.isStreaming) ? (
        <div className="flex flex-col md:flex-row gap-6 items-start">
          {/* ── Left Package Navigation Sidebar ── */}
          <Card className="w-full md:w-64 lg:w-96 shrink-0 md:sticky md:top-4 overflow-hidden shadow-sm">
            <CardHeader withBorder className="py-3 px-4 bg-neutral-50/60 dark:bg-neutral-800/40 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Box className="w-4 h-4 text-brand-primary" aria-hidden="true" />
                <Text size="sm" weight="bold" color="neutral-900" className="uppercase tracking-wider">
                  Packages
                </Text>
              </div>
              <Badge variant="neutral" size="xs">
                {availableComponents.length}
              </Badge>
            </CardHeader>

            <div className="p-3 border-b border-border bg-neutral-50/30 dark:bg-neutral-800/20">
              <Input
                placeholder="Search packages..."
                value={packageSearchQuery}
                onChange={(e) => setPackageSearchQuery(e.target.value)}
                icon={Search}
                className="h-8 text-xs"
              />
            </div>

            <div
              className="p-2 space-y-3 max-h-[50vh] md:max-h-[calc(100vh-24rem)] overflow-y-auto custom-scrollbar"
              role="listbox"
              aria-label="Packages navigation"
            >
              {/* ── 1. Licensing Sections (Only rendered for non-MIPS / Pyrenees) ── */}
              {!isMips && (
                <>
                  {/* ── MIPS Licensing Section (Rendered ONLY if customer has -1 product in FNO Entitlement) ── */}
                  {hasDash1Product && (
                    <div className="rounded-xl border border-border/80 overflow-hidden bg-card shadow-xs">
                      <button
                        type="button"
                        onClick={() => setIsMipsExpanded((prev) => !prev)}
                        className="w-full flex items-center justify-between p-3 hover:bg-neutral-10 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer"
                        aria-expanded={isMipsExpanded}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/30 border border-blue-100 dark:border-blue-800/60 flex items-center justify-center shrink-0">
                            <FileBadge className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          </div>
                          <div className="text-left min-w-0">
                            <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-800 leading-tight">
                              MIPS Licensing
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 font-semibold px-2.5 py-0.5 rounded-full text-xs" title={`Packages: ${mipsComponents.length}`}>
                            {mipsComponents.length}
                          </span>
                          {isMipsExpanded || packageSearchQuery.trim().length > 0 ? (
                            <ChevronDown className="w-4 h-4 text-neutral-500" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-neutral-500" />
                          )}
                        </div>
                      </button>

                      {(isMipsExpanded || packageSearchQuery.trim().length > 0) && (
                        <div className="border-t border-border">
                          {mipsComponents.length > 0 ? (
                            mipsComponents.map((comp) => renderPackageButton(comp, "mips"))
                          ) : (
                            <div className="px-3 py-2 text-xs text-neutral-400 italic">
                              No packages
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ── Synopsys Legacy Licensing Section (Rendered ONLY if customer has -0 product in FNO Entitlement) ── */}
                  {hasDash0Product && (
                    <div className="rounded-xl border border-border overflow-hidden bg-card shadow-xs">
                      <button
                        type="button"
                        onClick={() => setIsLegacyExpanded((prev) => !prev)}
                        className="w-full flex items-center justify-between p-3 hover:bg-neutral-10 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer"
                        aria-expanded={isLegacyExpanded}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-100 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
                            <Cpu className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          </div>
                          <div className="text-left min-w-0">
                            <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-800 leading-tight">
                              Synopsys Legacy Licensing
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 font-semibold px-2.5 py-0.5 rounded-full text-xs" title={`Packages: ${legacyComponents.length}`}>
                            {legacyComponents.length}
                          </span>
                          {isLegacyExpanded || packageSearchQuery.trim().length > 0 ? (
                            <ChevronDown className="w-4 h-4 text-neutral-500" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-neutral-500" />
                          )}
                        </div>
                      </button>

                      {(isLegacyExpanded || packageSearchQuery.trim().length > 0) && (
                        <div className="border-t border-border">
                          {legacyComponents.length > 0 ? (
                            legacyComponents.map((comp) => renderPackageButton(comp, "legacy"))
                          ) : (
                            <div className="px-3 py-2 text-xs text-neutral-400 italic">
                              No packages
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ── Partner Share Folder Section (Rendered for Pyrenees group if folder exists in Artifactory) ── */}
                  {filteredPartnerShare && (
                    <div className="rounded-xl border border-border overflow-hidden bg-card shadow-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setIsPartnerExpanded((prev) => !prev);
                          setSelectedPackageName(filteredPartnerShare.componentName);
                        }}
                        className={`w-full flex items-center justify-between p-3 hover:bg-neutral-10 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer ${selectedPackageName === filteredPartnerShare.componentName
                          ? "bg-brand-primary/5"
                          : ""
                          }`}
                        aria-expanded={isPartnerExpanded}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/30 border border-blue-100 dark:border-blue-800/60 flex items-center justify-center shrink-0">
                            <FileBadge className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          </div>
                          <div className="text-left min-w-0">
                            <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-800 leading-tight">
                              Partner Share Folder
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 font-semibold px-2.5 py-0.5 rounded-full text-xs"
                            title={`Items: ${partnerShareCount}`}
                          >
                            {partnerShareCount}
                          </span>
                          {isPartnerExpanded || packageSearchQuery.trim().length > 0 ? (
                            <ChevronDown className="w-4 h-4 text-neutral-500" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-neutral-500" />
                          )}
                        </div>
                      </button>

                      {(isPartnerExpanded || packageSearchQuery.trim().length > 0) && (
                        <div className="border-t border-border">
                          {renderPackageButton(filteredPartnerShare, "partner")}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* ── 2. Packages list (For MIPS: all packages rendered cleanly here; for Pyrenees: non-licensing packages) ── */}
              {otherComponents.length > 0 && (
                <div className="rounded-xl border border-border overflow-hidden bg-card shadow-xs divide-y divide-border">
                  {otherComponents.map((comp) => renderPackageButton(comp, "other"))}
                </div>
              )}

              {/* ── Empty message or discovery skeleton if no packages found yet ── */}
              {availableComponents.length === 0 && (
                product.isStreaming ? (
                  <div className="p-3 space-y-2.5">
                    <div className="h-9 rounded-lg bg-neutral-100 dark:bg-neutral-800/60 animate-pulse flex items-center px-3 gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-primary" />
                      <span className="text-xs text-neutral-500">Discovering packages...</span>
                    </div>
                    <div className="h-9 rounded-lg bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                    <div className="h-9 rounded-lg bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                  </div>
                ) : (
                  <div className="p-4 text-center text-xs text-neutral-400 italic">
                    {packageSearchQuery ? "No matching packages found" : "No packages available"}
                  </div>
                )
              )}
            </div>
          </Card>

          {/* ── Right Content Area ── */}
          {activeComponent ? (() => {
            const comp = activeComponent;
            const isVersioned = isVersionedPackage(comp);

            // Sort folders: "MIPS License Upgrade Patch" always on top,
            // then newest-first by version string if versioned,
            // otherwise alphabetically (A→Z) for consistent ordering (e.g. Linux before Windows)
            const folders = [...(comp.folders || [])].sort((a, b) => {
              const aIsPatch = isLicenseUpgradePatch(a.version);
              const bIsPatch = isLicenseUpgradePatch(b.version);
              if (aIsPatch && !bIsPatch) return -1;
              if (!aIsPatch && bIsPatch) return 1;

              if (isVersioned) return compareFolderVersions(b, a);

              // Alphabetical fallback — prevents random insertion-order differences
              return (a.version || "").localeCompare(b.version || "", undefined, { sensitivity: "base" });
            });
            const versionCount = comp.partnerTree
              ? (comp.partnerTree.subfolders?.length || 0) + (comp.partnerTree.files?.length ? 1 : 0)
              : folders.length;

            // Determine category color (matches left sidebar)
            const isPartner = isPartnerSharePackage(comp);
            const compCategory = !isMips && isMipsLicensingPackage(comp)
              ? "mips"
              : !isMips && isLegacyLicensingPackage(comp)
                ? "legacy"
                : isPartner
                  ? "partner"
                  : "other";
            const { color: derivedColor, bgColor: derivedBgColor } = getIconColors(comp.componentName);
            const categoryIconColor =
              compCategory === "mips"
                ? "text-blue-600 dark:text-blue-400"
                : compCategory === "legacy"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : compCategory === "partner"
                    ? "text-blue-600 dark:text-blue-400"
                    : derivedColor;
            const categoryIconBgColor =
              compCategory === "mips"
                ? "bg-blue-50 dark:bg-blue-900/30"
                : compCategory === "legacy"
                  ? "bg-emerald-50 dark:bg-emerald-900/30"
                  : compCategory === "partner"
                    ? "bg-blue-50 dark:bg-blue-900/30"
                    : derivedBgColor;

            const renderHierarchicalTree = (node: PartnerTreeNode, level = 0): React.ReactNode => {
              const nodeFiles = (node.files || []).filter(
                (f): f is ComponentFile => !!f && typeof f.url === "string" && f.url.trim().length > 0,
              );
              const subfolders = node.subfolders || [];

              if (level === 0) {
                return (
                  <div className="divide-y divide-border bg-card">
                    {nodeFiles.length > 0 && (
                      <details
                        open
                        className="group/folder border-b border-border last:border-b-0"
                      >
                        <summary className="flex items-center justify-between cursor-pointer select-none py-3 px-4 hover:bg-neutral-10 transition-colors [&::-webkit-details-marker]:hidden marker:content-['']">
                          <div className="flex items-center gap-2">
                            <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 group-open/folder:hidden" aria-hidden="true" />
                            <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400 hidden group-open/folder:block" aria-hidden="true" />
                            <Folder className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                            <Text size="sm" color="neutral-900" weight="bold">
                              Files
                            </Text>
                          </div>
                          <Text size="xs" color="neutral-400" weight="bold">
                            {nodeFiles.length} {nodeFiles.length === 1 ? "file" : "files"}
                          </Text>
                        </summary>
                        <div className="border-t border-border">
                          {renderFileTable(nodeFiles)}
                        </div>
                      </details>
                    )}
                    {subfolders.map((child) => renderHierarchicalTree(child, level + 1))}
                  </div>
                );
              }

              return (
                <details
                  key={`${node.path || node.name}:${level}`}
                  open
                  className="group/folder border-b border-border last:border-b-0"
                >
                  <summary
                    className="flex items-center justify-between cursor-pointer select-none py-3 px-4 hover:bg-neutral-10 transition-colors [&::-webkit-details-marker]:hidden marker:content-['']"
                    style={{ paddingLeft: `${Math.max(16, level * 20)}px` }}
                  >
                    <div className="flex items-center gap-2">
                      <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 group-open/folder:hidden" aria-hidden="true" />
                      <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400 hidden group-open/folder:block" aria-hidden="true" />
                      <Folder className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      <Text size="sm" color="neutral-900" weight="bold">
                        {node.name}
                      </Text>
                    </div>
                    <Text size="xs" color="neutral-400" weight="bold">
                      {nodeFiles.length} {nodeFiles.length === 1 ? "file" : "files"}
                    </Text>
                  </summary>

                  <div className="border-t border-border">
                    {nodeFiles.length > 0 && renderFileTable(nodeFiles)}
                    {subfolders.map((child) => renderHierarchicalTree(child, level + 1))}
                  </div>
                </details>
              );
            };

            if (!isVersioned) {
              // Non-versioned platform/utility packages (e.g. Synopsys License Utilities, LMD, Linux & Windows files)
              return (
                <div className="flex-1 min-w-0 w-full">
                  <Card key={comp.componentName} className="overflow-hidden">
                    {/* Package Card Header */}
                    <CardHeader withBorder className="gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <IconBadge
                          icon={isPartner ? Folder : Box}
                          color={categoryIconColor}
                          bgColor={categoryIconBgColor}
                          className="w-10 h-10 rounded-xl shrink-0 !p-2.5"
                        />
                        <div className="min-w-0">
                          <Heading level={3} color="neutral-900" className="text-sm font-bold leading-tight">
                            {comp.componentName}
                          </Heading>

                        </div>
                      </div>
                      {comp.isLoading || (versionCount === 0 && Boolean(product.isStreaming)) ? (
                        <Badge variant="neutral" size="sm" className="shrink-0 flex items-center gap-1.5">
                          <Loader2 className="w-3 h-3 animate-spin text-brand-primary" />
                          <span>Loading...</span>
                        </Badge>
                      ) : (
                        <Badge variant="neutral" size="sm" className="shrink-0">
                          {versionCount} {versionCount === 1 ? "folder" : "folders"}
                        </Badge>
                      )}
                    </CardHeader>

                    {/* All platform folders rendered directly in sequence (Linux first open, Windows below it) */}
                    {comp.isLoading || (versionCount === 0 && Boolean(product.isStreaming)) ? (
                      <div className="p-8 flex flex-col items-center justify-center gap-3 text-neutral-500 bg-card">
                        <Loader2 className="w-5 h-5 animate-spin text-brand-primary" />
                        <Text size="sm">Loading package folders and files...</Text>
                      </div>
                    ) : comp.partnerTree ? (
                      renderHierarchicalTree(comp.partnerTree)
                    ) : (
                      <div className="divide-y divide-border bg-card">
                        {folders.map((folder, folderIdx) => {
                          const files = (folder?.files || []).filter(
                            (f): f is ComponentFile =>
                              !!f && typeof f.url === "string" && f.url.trim().length > 0,
                          );
                          const folderName = folder.version || "General";

                          return (
                            <details
                              key={`${comp.componentName}:platform:${folderIdx}:${folderName}`}
                              open
                              className="group/folder border-b border-border last:border-b-0"
                            >
                              <summary className="flex items-center justify-between cursor-pointer select-none py-3 px-4 hover:bg-neutral-10 transition-colors [&::-webkit-details-marker]:hidden marker:content-['']">
                                <div className="flex items-center gap-2">
                                  <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 group-open/folder:hidden" aria-hidden="true" />
                                  <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400 hidden group-open/folder:block" aria-hidden="true" />
                                  <Folder className={`h-4 w-4 shrink-0 ${categoryIconColor}`} aria-hidden="true" />
                                  <Text size="sm" color="neutral-900" weight="bold">
                                    {folderName}
                                  </Text>
                                </div>
                                <Text size="xs" color="neutral-400" weight="bold">
                                  {files.length} {files.length === 1 ? "file" : "files"}
                                </Text>
                              </summary>

                              <div className="border-t border-border">
                                {renderFileTable(files)}
                              </div>
                            </details>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                </div>
              );
            }

            // Versioned releases (e.g. Y2026.06, Y2025.12)
            const latestFolder = folders[0];
            const olderFolders = folders.slice(1);

            const latestFiles = (latestFolder?.files || []).filter(
              (f): f is ComponentFile =>
                !!f && typeof f.url === "string" && f.url.trim().length > 0,
            );
            const latestVersionName = latestFolder?.version || "GA";

            return (
              <div className="flex-1 min-w-0 w-full">
                <Card key={comp.componentName} className="overflow-hidden">
                  {/* Package Card Header */}
                  <CardHeader withBorder className="gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <IconBadge
                        icon={Box}
                        color={categoryIconColor}
                        bgColor={categoryIconBgColor}
                        className="w-10 h-10 rounded-xl shrink-0 !p-2.5"
                      />
                      <div className="min-w-0">
                        <Heading level={3} color="neutral-900" className="text-sm font-bold leading-tight">
                          {comp.componentName}
                        </Heading>
                      </div>
                    </div>
                    <Badge variant="success-light" size="sm" className="shrink-0">
                      {versionCount} {versionCount === 1 ? "version" : "versions"}
                    </Badge>
                  </CardHeader>

                  {/* ── Latest Release Section ── */}
                  <details open className="group/latest border-b border-border">
                    <summary className="flex items-center justify-between cursor-pointer select-none py-3 px-4 bg-neutral-10/50 hover:bg-neutral-10 transition-colors [&::-webkit-details-marker]:hidden marker:content-['']">
                      <div className="flex items-center gap-2">
                        <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 group-open/latest:hidden" aria-hidden="true" />
                        <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400 hidden group-open/latest:block" aria-hidden="true" />
                        <Folder className={`h-4 w-4 shrink-0 ${categoryIconColor}`} aria-hidden="true" />
                        <Text size="sm" color="neutral-900" weight="bold">
                          {latestVersionName}
                        </Text>
                        <Badge variant="primary-light" size="xs" uppercase>
                          Latest Release
                        </Badge>
                      </div>
                      <Text size="xs" color="neutral-400" weight="bold">
                        {latestFiles.length} {latestFiles.length === 1 ? "file" : "files"}
                      </Text>
                    </summary>
                    <div className="border-t border-border">
                      {renderFileTable(latestFiles)}
                    </div>
                  </details>

                  {/* ── Older Releases Section ── */}
                  {olderFolders.length > 0 && (
                    <details className="group/older border-t border-border">
                      <summary className="flex items-center justify-between cursor-pointer select-none py-3 px-4 bg-card hover:bg-neutral-10 transition-colors [&::-webkit-details-marker]:hidden marker:content-['']">
                        <div className="flex items-center gap-2">
                          <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 group-open/older:hidden" aria-hidden="true" />
                          <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400 hidden group-open/older:block" aria-hidden="true" />
                          <Text size="xs" color="neutral-500" weight="bold" uppercase tracking="wider">
                            Older Releases
                          </Text>
                        </div>
                        <Badge variant="violet-light" size="sm">
                          {olderFolders.length} {olderFolders.length === 1 ? "version" : "versions"}
                        </Badge>
                      </summary>

                      <div className="divide-y divide-border border-t border-border bg-card">
                        {olderFolders.map((folder, folderIdx) => {
                          const files = (folder?.files || []).filter(
                            (f): f is ComponentFile =>
                              !!f && typeof f.url === "string" && f.url.trim().length > 0,
                          );
                          const versionName = folder.version || "Unspecified";

                          return (
                            <details
                              key={`${comp.componentName}:older:${folderIdx}:${versionName}`}
                              className="group/folder border-b border-border last:border-b-0"
                            >
                              <summary className="flex items-center justify-between cursor-pointer select-none py-3 px-4 hover:bg-neutral-10 transition-colors [&::-webkit-details-marker]:hidden marker:content-['']">
                                <div className="flex items-center gap-2">
                                  <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 group-open/folder:hidden" aria-hidden="true" />
                                  <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400 hidden group-open/folder:block" aria-hidden="true" />
                                  <Folder className={`h-4 w-4 shrink-0 ${categoryIconColor}`} aria-hidden="true" />
                                  <Text size="sm" color="neutral-900" weight="bold">
                                    {versionName}
                                  </Text>
                                </div>
                                <Text size="xs" color="neutral-400" weight="bold">
                                  {files.length} {files.length === 1 ? "file" : "files"}
                                </Text>
                              </summary>

                              <div className="border-t border-border">
                                {renderFileTable(files)}
                              </div>
                            </details>
                          );
                        })}
                      </div>
                    </details>
                  )}
                </Card>
              </div>
            );
          })() : product.isStreaming ? (
            <div className="flex-1 min-w-0 w-full">
              <Card className="p-12 text-center flex flex-col items-center justify-center gap-3 bg-card shadow-xs">
                <Loader2 className="w-7 h-7 animate-spin text-brand-primary" />
                <Heading level={4} className="font-semibold text-neutral-900 dark:text-neutral-100">
                  Discovering Entitlement Packages...
                </Heading>
                <Text size="sm" variant="muted">
                  Resolving software packages for this site in real time.
                </Text>
              </Card>
            </div>
          ) : (
            <div className="flex-1 min-w-0 w-full">
              <Empty
                icon={Package}
                heading="No Downloads Available"
                message="No entitlement packages or licensing downloads are available for this site."
              />
            </div>
          )}
        </div>
      ) : (
        <Empty
          icon={Package}
          heading="No Downloads Available"
          message="No entitlement packages or licensing files found."
        />
      )}
    </div>
  );
}

export default ProductDetailCard;
