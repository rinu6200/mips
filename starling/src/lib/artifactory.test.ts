
import {
  buildArtifactoryFolderUrl,
  getArtifactoryRepository,
  isMipsProduct,
  MIPS_ARTIFACTORY_REPOSITORY,
  SNPS_ARTIFACTORY_REPOSITORY,
} from "@/lib/artifactory";

describe("lib/artifactory", () => {
  describe("getArtifactoryRepository", () => {
    test("uses the SNPS repository for -0 products", () => {
      expect(getArtifactoryRepository({ productId: "A279-0" })).toBe(
        SNPS_ARTIFACTORY_REPOSITORY,
      );
    });

    test("uses the MIPS repository for -1 products and MIPS metadata", () => {
      expect(getArtifactoryRepository({ productId: "A447-1" })).toBe(
        MIPS_ARTIFACTORY_REPOSITORY,
      );
      expect(
        isMipsProduct({ productId: "X123", productFamily: "MIPS Packages" }),
      ).toBe(true);
    });
  });

  describe("buildArtifactoryFolderUrl", () => {
    test("generates the JFrog folder URL", () => {
      expect(
        buildArtifactoryFolderUrl(
          "/ARC/arc_ARCitect/GA",
          SNPS_ARTIFACTORY_REPOSITORY,
        ),
      ).toBe(
        "https://atlasportal.jfrog.io/ui/repos/tree/General/pr-artifacts-prod/ARC/arc_ARCitect/GA",
      );
    });

    test("handles leading and trailing slashes", () => {
      expect(
        buildArtifactoryFolderUrl("///ARC/Tools///", SNPS_ARTIFACTORY_REPOSITORY),
      ).toBe(
        "https://atlasportal.jfrog.io/ui/repos/tree/General/pr-artifacts-prod/ARC/Tools",
      );
    });

    test("encodes spaces and special characters per path segment", () => {
      expect(
        buildArtifactoryFolderUrl(
          "/ARC Tools/Build #1/R&D",
          MIPS_ARTIFACTORY_REPOSITORY,
        ),
      ).toBe(
        "https://atlasportal.jfrog.io/ui/repos/tree/General/pp-artifacts-prod/ARC%20Tools/Build%20%231/R%26D",
      );
    });

    test("does not generate links for empty or unsafe paths", () => {
      expect(
        buildArtifactoryFolderUrl("", SNPS_ARTIFACTORY_REPOSITORY),
      ).toBeNull();
      expect(
        buildArtifactoryFolderUrl("   ", SNPS_ARTIFACTORY_REPOSITORY),
      ).toBeNull();
      expect(
        buildArtifactoryFolderUrl(
          "https://evil.example/path",
          SNPS_ARTIFACTORY_REPOSITORY,
        ),
      ).toBeNull();
      expect(
        buildArtifactoryFolderUrl("/ARC/../secret", SNPS_ARTIFACTORY_REPOSITORY),
      ).toBeNull();
    });

    test("does not duplicate repository prefixes", () => {
      expect(
        buildArtifactoryFolderUrl(
          "/pr-artifacts-prod/ARC/GA",
          SNPS_ARTIFACTORY_REPOSITORY,
        ),
      ).toBe(
        "https://atlasportal.jfrog.io/ui/repos/tree/General/pr-artifacts-prod/ARC/GA",
      );
    });
  });
});
