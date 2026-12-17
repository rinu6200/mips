
export const JFROG_ARTIFACTORY_HOST = "https://atlasportal.jfrog.io";
export const SNPS_ARTIFACTORY_REPOSITORY = "pr-artifacts-prod";
export const MIPS_ARTIFACTORY_REPOSITORY = "pp-artifacts-prod";

export type ArtifactoryRepository =
  | typeof SNPS_ARTIFACTORY_REPOSITORY
  | typeof MIPS_ARTIFACTORY_REPOSITORY;

export interface ArtifactoryProductContext {
  productId?: string | null;
  name?: string | null;
  productLine?: string | null;
  productFamily?: string | null;
  isMips?: boolean | null;
  mipsProducts?: unknown[] | null;
}

export interface ArtifactoryComponentContext {
  name?: string | null;
  componentName?: string | null;
  productCodes?: string[] | null;
}

const hasMipsMarker = (value: unknown): boolean => {
  if (typeof value !== "string") return false;

  const normalized = value.trim().toLowerCase();

  return (
    normalized.includes("mips") ||
    normalized.includes("riscv") ||
    normalized.includes("mti")
  );
};

export const isMipsProduct = (
  product: ArtifactoryProductContext,
  components: ArtifactoryComponentContext[] = [],
): boolean => {
  const productId = product.productId?.trim().toLowerCase() ?? "";

  // Explicit MIPS data and Download Hub MIPS markers are authoritative.
  if (
    product.isMips === true ||
    (product.mipsProducts?.length ?? 0) > 0
  ) {
    return true;
  }

  if (productId.endsWith("-1") || productId.includes("mipslmd-1")) {
    return true;
  }

  // Suffix -0 and Synopsys naming are explicit SNPS markers.
  if (
    productId.endsWith("-0") ||
    [product.name, product.productLine, product.productFamily].some(
      (value) =>
        typeof value === "string" &&
        (value.toLowerCase().includes("snps") ||
          value.toLowerCase().includes("synopsys")),
    )
  ) {
    return false;
  }

  if (
    [product.name, product.productLine, product.productFamily].some(
      hasMipsMarker,
    )
  ) {
    return true;
  }

  return components.some((component) => {
    const name = component.name ?? component.componentName ?? "";
    const lowerName = name.toLowerCase();

    if (
      lowerName.includes("scl") ||
      lowerName.includes("synopsys license utilities")
    ) {
      return false;
    }

    if (
      hasMipsMarker(name) ||
      (component.productCodes ?? []).some((code) =>
        code.toLowerCase().endsWith("-1"),
      )
    ) {
      return true;
    }

    return (
      lowerName.endsWith("-1") ||
      lowerName.includes("mipslmd-1")
    );
  });
};

export const getArtifactoryRepository = (
  product: ArtifactoryProductContext,
  components: ArtifactoryComponentContext[] = [],
): ArtifactoryRepository =>
  isMipsProduct(product, components)
    ? MIPS_ARTIFACTORY_REPOSITORY
    : SNPS_ARTIFACTORY_REPOSITORY;

const stripKnownRepositoryPrefixes = (path: string): string => {
  let cleaned = path.trim();

  for (const prefix of [
    "/artifactory/pr-artifacts-prod/",
    "/artifactory/pp-artifacts-prod/",
    "/pr-artifacts-prod/",
    "/pp-artifacts-prod/",
  ]) {
    if (cleaned.startsWith(prefix)) {
      return cleaned.slice(prefix.length);
    }
  }

  return cleaned.replace(/^\/+/, "").replace(/\/+$/, "");
};

export const buildArtifactoryFolderUrl = (
  artifactPath: string,
  repositoryKey: ArtifactoryRepository,
): string | null => {
  if (typeof artifactPath !== "string") return null;

  const trimmed = artifactPath.trim();

  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes("\\")) {
    return null;
  }
  if (/[\x00-\x1F\x7F]/.test(trimmed)) return null;

  const cleaned = stripKnownRepositoryPrefixes(trimmed);

  if (!cleaned) return null;

  const segments = cleaned.split("/").filter(Boolean);

  if (segments.length === 0) return null;
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return null;
  }

  const encodedSegments = segments.map((segment) =>
    encodeURIComponent(segment),
  );

  if (
    ![
      SNPS_ARTIFACTORY_REPOSITORY,
      MIPS_ARTIFACTORY_REPOSITORY,
    ].includes(repositoryKey)
  ) {
    return null;
  }

  return `${JFROG_ARTIFACTORY_HOST}/ui/repos/tree/General/${repositoryKey}/${encodedSegments.join("/")}`;
};
