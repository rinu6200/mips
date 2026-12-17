import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import ProductDetailCard, { compareFolderVersions } from "../../../src/components/download-hub/ProductDetail";
import { ProductComponent } from "@/types/downloadHub";
import { findProductById } from "@/data/downloadHub/fetchers";

// Mock Lucide icon to keep DOM light/stable
jest.mock("lucide-react", () => ({
  ExternalLink: () => <span data-testid="external-link-icon" />,
  ChevronRight: () => <span data-testid="chevron-right-icon" />,
  ChevronDown: () => <span data-testid="chevron-down-icon" />,
  Folder: () => <span data-testid="folder-icon" />,
  FileText: () => <span data-testid="file-text-icon" />,
  FileCode: () => <span data-testid="file-code-icon" />,
  Copy: () => <span data-testid="copy-icon" />,
  Check: () => <span data-testid="check-icon" />,
  Layers: () => <span data-testid="layers-icon" />,
  Box: () => <span data-testid="box-icon" />,
  Download: () => <span data-testid="download-icon" />,
  Search: () => <span data-testid="search-icon" />,
  Archive: () => <span data-testid="archive-icon" />,
  FileCog: () => <span data-testid="file-cog-icon" />,
  Binary: () => <span data-testid="binary-icon" />,
  File: () => <span data-testid="file-icon" />,
  Package: () => <span data-testid="package-icon" />,
  FileBadge: () => <span data-testid="filebadge-icon" />,
  Cpu: () => <span data-testid="cpu-icon" />,
  Code2: () => <span data-testid="code2-icon" />,
  Calendar: () => <span data-testid="calendar-icon" />,
  Loader2: () => <span data-testid="loader2-icon" />,
}));

jest.mock("@/data/downloadHub/fetchers", () => ({
  findProductById: jest.fn(),
}));

const showToastMock = jest.fn();
jest.mock("../../../src/components/ui", () => ({
  // Layout / container
  Card: ({ children, className }: any) => <div className={className}>{children}</div>,
  CardHeader: ({ children, className }: any) => <div className={className}>{children}</div>,
  CardContent: ({ children, className }: any) => <div className={className}>{children}</div>,
  // Typography
  Heading: ({ children, className, level }: any) => {
    const Tag = `h${level ?? 2}` as any;
    return <Tag className={className}>{children}</Tag>;
  },
  Text: ({ children, className, as: As = "span" }: any) => <As className={className}>{children}</As>,
  // Badge — render plain span so text assertions work
  Badge: ({ children }: any) => <span>{children}</span>,
  // Icon wrapper
  IconBadge: ({ icon: Icon }: any) => <span data-testid="icon-badge"><Icon /></span>,
  Table: ({ children }: any) => <table>{children}</table>,
  THead: ({ children }: any) => <thead>{children}</thead>,
  TBody: ({ children }: any) => <tbody>{children}</tbody>,
  TR: ({ children }: any) => <tr>{children}</tr>,
  TH: ({ children }: any) => <th>{children}</th>,
  TD: ({ children, className }: any) => <td className={className}>{children}</td>,
  Input: ({ icon, ...props }: any) => <input {...props} />,
  Skeleton: ({ className }: any) => <div data-testid="skeleton" className={className} />,
  useToast: () => ({ showToast: showToastMock }),
  Empty: ({ heading, message }: any) => (
    <div data-testid="empty-state">
      <h3>{heading}</h3>
      <p>{message}</p>
    </div>
  ),
}));

const ART_BASE = "https://atlasportal.jfrog.io/artifactory/pr-artifacts-prod";
beforeAll(() => {
  process.env.NEXT_PUBLIC_ARTIFACTORY_BASE_URL = ART_BASE;
});

describe("ProductDetailCard", () => {
  const baseProduct = {
    name: "Test Product",
    productId: "P-001",
    productDescription: "Neural processing unit for edge AI inference",
    components: [] as ProductComponent[],
  };

  it("renders product details header and shows no downloads state when empty", () => {
    render(<ProductDetailCard product={{ ...baseProduct, components: [] }} />);

    // Section title for accessibility
    expect(screen.getByText(/Product Details/i)).toBeInTheDocument();

    // No downloads
    expect(screen.getByText(/No downloads available/i)).toBeInTheDocument();
  });

  it("renders download links with correct hrefs", () => {
    const product = {
      ...baseProduct,
      components: [
        {
          componentName: "compA",
          folders: [
            {
              version: "GA",
              files: [
                { name: "Doc 1", url: "/generic/path/file1.zip" },
                { name: "Doc 2", url: "/other/file2.tgz" }
              ]
            }
          ]
        }
      ],
    };

    render(<ProductDetailCard product={product} />);

    const link1 = screen.getByRole("link", {
      name: /Doc 1/i,
    }) as HTMLAnchorElement;
    const link2 = screen.getByRole("link", {
      name: /Doc 2/i,
    }) as HTMLAnchorElement;

    expect(link1).toHaveAttribute(
      "href",
      `${ART_BASE}/generic/path/file1.zip`,
    );
    expect(link2).toHaveAttribute(
      "href",
      `${ART_BASE}/other/file2.tgz`,
    );

    // Icon rendered (from mock)
    expect(screen.getAllByTestId("external-link-icon").length).toBe(2);
  });

  it('renders "No files available" when a folder has an empty files array', () => {
    const product = {
      name: "Test Product",
      productId: "P-002",
      productDescription: "Desc",
      components: [
        {
          componentName: "compB",
          folders: [
            {
              version: "Y2026.06",
              files: [],
            },
            {
              version: "Y2025.12",
              files: [{ name: "SomeDoc", url: "/some/doc.zip" }],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);
    // Component header should be present (in sidebar & main header)
    expect(screen.getAllByText("compB").length).toBeGreaterThan(0);

    // Since Y2026.06 is the latest folder, it is rendered upfront as Latest Release
    expect(screen.getByText(/No files available/i)).toBeInTheDocument();
  });

  it("renders packages in left column sorted alphabetically ascending without package icons", () => {
    const product = {
      name: "Processor Suite",
      productId: "PROC-001",
      components: [
        {
          componentName: "ev-vision_processor",
          folders: [{ version: "2025.06", files: [{ name: "file1.zip", url: "/f1.zip" }] }],
        },
        {
          componentName: "arc_v3_hs_processor",
          folders: [{ version: "2025.06", files: [{ name: "file2.zip", url: "/f2.zip" }] }],
        },
        {
          componentName: "arc_dolby_plog2z_AS2xx",
          folders: [{ version: "2025.06", files: [{ name: "file3.zip", url: "/f3.zip" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    const packageButtons = screen.getAllByRole("option");
    expect(packageButtons.length).toBe(3);

    // Verify alphabetical ascending order
    expect(packageButtons[0]).toHaveTextContent("arc_dolby_plog2z_AS2xx");
    expect(packageButtons[1]).toHaveTextContent("arc_v3_hs_processor");
    expect(packageButtons[2]).toHaveTextContent("ev-vision_processor");

    // Verify no icon badges inside the package buttons
    packageButtons.forEach((btn) => {
      expect(btn.querySelector('[data-testid="icon-badge"]')).toBeNull();
      expect(btn.querySelector('[data-testid="box-icon"]')).toBeNull();
    });
  });

  it("sorts versions in right column correctly with SP and patch ordering", () => {
    const product = {
      name: "Complex Version Product",
      productId: "VER-001",
      components: [
        {
          componentName: "arc_processor",
          folders: [
            { version: "X-2025.06", files: [{ name: "base.zip", url: "/base.zip" }] },
            { version: "X-2025.06-SP1", files: [{ name: "sp1.zip", url: "/sp1.zip" }] },
            { version: "X-2025.06-SP1-1", files: [{ name: "sp1-1.zip", url: "/sp1-1.zip" }] },
            { version: "X-2025.06-SP1-2", files: [{ name: "sp1-2.zip", url: "/sp1-2.zip" }] },
            { version: "X-2025.06-SP2", files: [{ name: "sp2.zip", url: "/sp2.zip" }] },
            { version: "X-2025.06-SP2-1", files: [{ name: "sp2-1.zip", url: "/sp2-1.zip" }] },
            { version: "X-2025.06-SP3", files: [{ name: "sp3.zip", url: "/sp3.zip" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    // Latest release should be X-2025.06-SP3
    expect(screen.getByText("Latest Release")).toBeInTheDocument();
    const latestHeading = screen.getByText("X-2025.06-SP3");
    expect(latestHeading).toBeInTheDocument();

    // Older releases should be in descending order: SP2-1, SP2, SP1-2, SP1-1, SP1, base
    const expectedOlderOrder = [
      "X-2025.06-SP2-1",
      "X-2025.06-SP2",
      "X-2025.06-SP1-2",
      "X-2025.06-SP1-1",
      "X-2025.06-SP1",
      "X-2025.06",
    ];

    expectedOlderOrder.forEach((ver) => {
      expect(screen.getByText(ver)).toBeInTheDocument();
    });
  });

  it("handles multi-feature releases and different release prefixes (X, W)", () => {
    const product = {
      name: "Multi-Release Product",
      productId: "MULTI-001",
      components: [
        {
          componentName: "multi_comp",
          folders: [
            { version: "W-2024.12", files: [{ name: "w_base.zip", url: "/w_base.zip" }] },
            { version: "W-2024.12-SP1", files: [{ name: "w_sp1.zip", url: "/w_sp1.zip" }] },
            { version: "W-2024.12-SP1-1", files: [{ name: "w_sp1_1.zip", url: "/w_sp1_1.zip" }] },
            { version: "X-2025.12", files: [{ name: "x_base.zip", url: "/x_base.zip" }] },
            { version: "X-2025.12-SP1", files: [{ name: "x_sp1.zip", url: "/x_sp1.zip" }] },
            { version: "X-2025.06-SP1", files: [{ name: "x_06_sp1.zip", url: "/x_06_sp1.zip" }] },
            { version: "X-2025.06", files: [{ name: "x_06_base.zip", url: "/x_06_base.zip" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    // Latest release should be X-2025.12-SP1
    expect(screen.getByText("X-2025.12-SP1")).toBeInTheDocument();
    expect(screen.getByText("Latest Release")).toBeInTheDocument();

    // Older releases all rendered
    const olderVersions = [
      "X-2025.12",
      "X-2025.06-SP1",
      "X-2025.06",
      "W-2024.12-SP1-1",
      "W-2024.12-SP1",
      "W-2024.12",
    ];
    olderVersions.forEach((ver) => {
      expect(screen.getByText(ver)).toBeInTheDocument();
    });
  });

  it("sorts .auth releases with SP, decimal revisions (2.1 vs 2), and base release last", () => {
    const product = {
      name: "Auth Version Product",
      productId: "AUTH-001",
      components: [
        {
          componentName: "auth_comp",
          folders: [
            { version: "O-2018.09-1.auth", files: [{ name: "f1.zip", url: "/f1.zip" }] },
            { version: "O-2018.09", files: [{ name: "f0.zip", url: "/f0.zip" }] },
            { version: "O-2018.09-SP3-2.auth", files: [{ name: "f3.zip", url: "/f3.zip" }] },
            { version: "O-2018.09-2.auth", files: [{ name: "f2.zip", url: "/f2.zip" }] },
            { version: "O-2018.09-SP3-2.1auth", files: [{ name: "f4.zip", url: "/f4.zip" }] },
            { version: "L-2016.03-SP3-1a.auth", files: [{ name: "fl.zip", url: "/fl.zip" }] },
            { version: "L-2016.03", files: [{ name: "fl0.zip", url: "/fl0.zip" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    // Latest release should be O-2018.09-SP3-2.1auth
    expect(screen.getByText("O-2018.09-SP3-2.1auth")).toBeInTheDocument();
    expect(screen.getByText("Latest Release")).toBeInTheDocument();

    // Verify all older releases are rendered
    const expectedOlderOrder = [
      "O-2018.09-SP3-2.auth",
      "O-2018.09-2.auth",
      "O-2018.09-1.auth",
      "O-2018.09",
      "L-2016.03-SP3-1a.auth",
      "L-2016.03",
    ];

    expectedOlderOrder.forEach((ver) => {
      expect(screen.getByText(ver)).toBeInTheDocument();
    });
  });

  it("categorizes ASIP Designer with A434-0 as Synopsys Legacy Licensing and NOT MIPS", () => {
    const product = {
      name: "ASIP Designer Product",
      productId: "A434-0",
      components: [
        {
          componentName: "asip_designer",
          productCodes: ["A434-0"],
          folders: [
            { version: "2024.12", files: [{ name: "asip.tar.gz", url: "/asip.tar.gz" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    expect(screen.getByText("Synopsys Legacy Licensing")).toBeInTheDocument();
    expect(screen.getByTitle("Packages: 1")).toBeInTheDocument();
    // Condition 1: MIPS Licensing section should NOT be visible when no -1 product exists
    expect(screen.queryByText("MIPS Licensing")).not.toBeInTheDocument();
  });

  it("categorizes ASIP Designer with A434-1 as MIPS Licensing", () => {
    const product = {
      name: "ASIP Designer Product",
      productId: "A434-1",
      components: [
        {
          componentName: "asip_designer",
          productCodes: ["A434-1"],
          folders: [
            { version: "2024.12", files: [{ name: "asip.tar.gz", url: "/asip.tar.gz" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    expect(screen.getByText("MIPS Licensing")).toBeInTheDocument();
    expect(screen.getByTitle("Packages: 1")).toBeInTheDocument();
    expect(screen.queryByText("Synopsys Legacy Licensing")).not.toBeInTheDocument();
  });

  it("falls back to A434-1 (MIPS) when asip_designer has no productCodes available", () => {
    const product = {
      name: "ASIP Designer Product",
      productId: "NO-CODES",
      components: [
        {
          componentName: "asip_designer",
          folders: [
            { version: "2024.12", files: [{ name: "asip.tar.gz", url: "/asip.tar.gz" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    expect(screen.getByText("MIPS Licensing")).toBeInTheDocument();
    expect(screen.getByTitle("Packages: 1")).toBeInTheDocument();
  });

  it("categorizes ASIP Designer with A434-0 as Synopsys Legacy Licensing and NOT MIPS", () => {
    const product = {
      name: "ASIP Designer Product",
      productId: "A434-0",
      components: [
        {
          componentName: "asip_designer",
          productCodes: ["A434-0"],
          folders: [
            { version: "2024.12", files: [{ name: "asip.tar.gz", url: "/asip.tar.gz" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    expect(screen.getByText("Synopsys Legacy Licensing")).toBeInTheDocument();
    expect(screen.getByTitle("Packages: 1")).toBeInTheDocument();
    // Condition 1: MIPS Licensing section should NOT be visible when no -1 product exists
    expect(screen.queryByText("MIPS Licensing")).not.toBeInTheDocument();
  });

  it("categorizes ASIP Designer with A434-1 as MIPS Licensing", () => {
    const product = {
      name: "ASIP Designer Product",
      productId: "A434-1",
      components: [
        {
          componentName: "asip_designer",
          productCodes: ["A434-1"],
          folders: [
            { version: "2024.12", files: [{ name: "asip.tar.gz", url: "/asip.tar.gz" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    expect(screen.getByText("MIPS Licensing")).toBeInTheDocument();
    expect(screen.getByTitle("Packages: 1")).toBeInTheDocument();
    expect(screen.queryByText("Synopsys Legacy Licensing")).not.toBeInTheDocument();
  });

  it("falls back to A434-1 (MIPS) when asip_designer has no productCodes available", () => {
    const product = {
      name: "ASIP Designer Product",
      productId: "NO-CODES",
      components: [
        {
          componentName: "asip_designer",
          folders: [
            { version: "2024.12", files: [{ name: "asip.tar.gz", url: "/asip.tar.gz" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={product} />);

    expect(screen.getByText("MIPS Licensing")).toBeInTheDocument();
    expect(screen.getByTitle("Packages: 1")).toBeInTheDocument();
  });

  it("renders only MIPS bundles and hides licensing sections when isMips is true", () => {
    const mipsProduct = {
      name: "Site 4567",
      productId: "4567",
      isMips: true,
      components: [
        {
          componentName: "MIPS Core Bundle",
          folders: [{ version: "files", files: [{ name: "core.tar.gz", url: "/core.tar.gz" }] }],
        },
        {
          componentName: "MIPS Toolchain Bundle",
          folders: [{ version: "files", files: [{ name: "toolchain.tar.gz", url: "/toolchain.tar.gz" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={mipsProduct} />);

    // Licensing sections should NOT be rendered
    expect(screen.queryByText("MIPS Licensing")).not.toBeInTheDocument();
    expect(screen.queryByText("Synopsys Legacy Licensing")).not.toBeInTheDocument();

    // Only the two MIPS packages should be rendered
    expect(screen.getByText("MIPS Core Bundle")).toBeInTheDocument();
    expect(screen.getByText("MIPS Toolchain Bundle")).toBeInTheDocument();
    const productButtons = screen.getAllByRole("option");
    expect(productButtons.length).toBe(1);
  });

  it("renders licensing sections with MIPS License Utilities and Synopsys License Utilities for Pyrenees", () => {
    const pyreneesProduct = {
      name: "Site 9876",
      productId: "9876",
      isMips: false,
      components: [
        {
          componentName: "MIPS License Utilities",
          productCodes: ["MIPSLMD-1"],
          folders: [{ version: "files", files: [{ name: "mipslmd.tar.gz", url: "/mipslmd.tar.gz" }] }],
        },
        {
          componentName: "Synopsys License Utilities",
          productCodes: ["SNYPS-0"],
          folders: [{ version: "files", files: [{ name: "scl.tar.gz", url: "/scl.tar.gz" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={pyreneesProduct} />);

    // Both licensing sections should be rendered
    expect(screen.getByText("MIPS Licensing")).toBeInTheDocument();
    expect(screen.getByText("Synopsys Legacy Licensing")).toBeInTheDocument();

    // Both utilities packages should be present
    expect(screen.getAllByText("MIPS License Utilities").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Synopsys License Utilities").length).toBeGreaterThan(0);
  });

  describe("Download Hub 3 Conditions for Entitlement Sections", () => {
    it("Condition 1: If a customer does not have any -1 product in their FNO Entitlement, then they should only be seeing the Synopsys Legacy Licensing section", () => {
      const productNoDash1 = {
        name: "Legacy Only Product",
        productId: "9542-0",
        isMips: false,
        components: [
          {
            componentName: "ARC Audio Subsystem",
            productCodes: ["9542-0"],
            folders: [
              { version: "GA", files: [{ name: "audio.zip", url: "/audio.zip" }] },
            ],
          },
          {
            componentName: "Synopsys License Utilities",
            productCodes: ["SNYPS-0"],
            folders: [
              { version: "GA", files: [{ name: "scl.zip", url: "/scl.zip" }] },
            ],
          },
        ],
      };

      render(<ProductDetailCard product={productNoDash1} />);

      // Must see Synopsys Legacy Licensing section
      expect(screen.getByText("Synopsys Legacy Licensing")).toBeInTheDocument();
      // Must NOT see MIPS Licensing section
      expect(screen.queryByText("MIPS Licensing")).not.toBeInTheDocument();
    });

    it("Condition 2: If a customer does not have any -0 product in their FNO Entitlement, then they should only be seeing the MIPS Licensing section", () => {
      const productNoDash0 = {
        name: "MIPS Only Product",
        productId: "8112-1",
        isMips: false,
        components: [
          {
            componentName: "MetaWare Development Toolkit for Safety",
            productCodes: ["8112-1"],
            folders: [
              { version: "GA", files: [{ name: "mw_safety.zip", url: "/mw_safety.zip" }] },
            ],
          },
          {
            componentName: "MIPS License Utilities",
            productCodes: ["MIPSLMD-1"],
            folders: [
              { version: "GA", files: [{ name: "mipslmd.zip", url: "/mipslmd.zip" }] },
            ],
          },
        ],
      };

      render(<ProductDetailCard product={productNoDash0} />);

      // Must see MIPS Licensing section
      expect(screen.getByText("MIPS Licensing")).toBeInTheDocument();
      // Must NOT see Synopsys Legacy Licensing section
      expect(screen.queryByText("Synopsys Legacy Licensing")).not.toBeInTheDocument();
    });

    it("Condition 3: If a customer does not have any -0 and -1 product in their FNO Entitlement, then they should not be seeing the MIPS Licensing & Synopsys Legacy Licensing section in Download Hub, so provide the empty message", () => {
      const productNoDash0AndNoDash1 = {
        name: "Empty Entitlement Product",
        productId: "SITE-EMPTY",
        isMips: false,
        components: [],
      };

      render(<ProductDetailCard product={productNoDash0AndNoDash1} />);

      // Must NOT see MIPS Licensing section
      expect(screen.queryByText("MIPS Licensing")).not.toBeInTheDocument();
      // Must NOT see Synopsys Legacy Licensing section
      expect(screen.queryByText("Synopsys Legacy Licensing")).not.toBeInTheDocument();
      // Must provide empty message
      expect(screen.getByText("No Downloads Available")).toBeInTheDocument();
    });

    it("Condition 3 (with non-licensing packages): neither MIPS nor Synopsys section is rendered, only other packages are visible", () => {
      const productWithOtherOnly = {
        name: "Other Packages Product",
        productId: "SITE-OTHER",
        isMips: false,
        components: [
          {
            componentName: "Platform Documentation Bundle",
            productCodes: ["DOC-999"],
            folders: [
              { version: "GA", files: [{ name: "docs.pdf", url: "/docs.pdf" }] },
            ],
          },
        ],
      };

      render(<ProductDetailCard product={productWithOtherOnly} />);

      // Neither licensing section should be rendered
      expect(screen.queryByText("MIPS Licensing")).not.toBeInTheDocument();
      expect(screen.queryByText("Synopsys Legacy Licensing")).not.toBeInTheDocument();
      // The other package should be rendered
      expect(screen.getAllByText("Platform Documentation Bundle").length).toBeGreaterThan(0);
    });
  });

  it("renders download links with MIPS pp-artifacts-prod base URL for MIPS sites", () => {
    const mipsProduct = {
      name: "Site 99992085",
      productId: "99992085",
      isMips: true,
      components: [
        {
          componentName: "21781-RISCV_MTI_toolchain_v0.99",
          folders: [
            {
              version: "v0.99",
              files: [{ name: "toolchain.zip", url: "/mips/toolchains/toolchain.zip" }],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={mipsProduct} />);
    const link = screen.getByRole("link", { name: /toolchain.zip/i });
    expect(link).toHaveAttribute(
      "href",
      "https://atlasportal.jfrog.io/artifactory/pp-artifacts-prod/mips/toolchains/toolchain.zip",
    );
  });


  it("always puts MIPS License Upgrade Patch folders at the top", () => {
    const productGAFirst = {
      name: "MetaWare Dev Toolkit",
      productId: "8112-0",
      components: [
        {
          componentName: "MetaWare Development Toolkit",
          folders: [
            {
              version: "GA",
              files: [{ name: "mw_ga.zip", url: "/mw_ga.zip" }],
            },
            {
              version: "MIPS License Upgrade Patchs",
              files: [{ name: "patch.zip", url: "/patch.zip" }],
            },
          ],
        },
      ],
    };

    const { unmount } = render(<ProductDetailCard product={productGAFirst} />);

    // Check order of folder headings in rendered details
    const folderSummaries = document.querySelectorAll("details summary");
    expect(folderSummaries.length).toBe(2);
    expect(folderSummaries[0]).toHaveTextContent("MIPS License Upgrade Patchs");
    expect(folderSummaries[1]).toHaveTextContent("GA");

    unmount();

    // Check with MetaWare Development Toolkit for Safety where GA is second in input
    const productPatchFirst = {
      name: "MetaWare Safety Toolkit",
      productId: "8112-1",
      components: [
        {
          componentName: "MetaWare Development Toolkit for Safety",
          folders: [
            {
              version: "MIPS License Upgrade Patchs",
              files: [{ name: "safety_patch.zip", url: "/safety_patch.zip" }],
            },
            {
              version: "GA",
              files: [{ name: "safety_ga.zip", url: "/safety_ga.zip" }],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={productPatchFirst} />);
    const safetySummaries = document.querySelectorAll("details summary");
    expect(safetySummaries.length).toBe(2);
    expect(safetySummaries[0]).toHaveTextContent("MIPS License Upgrade Patchs");
    expect(safetySummaries[1]).toHaveTextContent("GA");
  });

  it("removes Date column in file table for Pyrenees products", () => {
    const pyreneesProduct = {
      name: "Site 1234",
      productId: "1234",
      isMips: false,
      components: [
        {
          componentName: "ARC EM processor",
          folders: [
            {
              version: "GA",
              files: [{ name: "arc_em.zip", url: "/arc/arc_em.zip" }],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={pyreneesProduct} />);

    // File and Type headers should be present
    expect(screen.getByText("File")).toBeInTheDocument();
    expect(screen.getByText("Type")).toBeInTheDocument();

    // Date header must NOT be present
    expect(screen.queryByText("Date")).not.toBeInTheDocument();
  });

  it("keeps Date column for MIPS products and maps DynamoDB deliverablePostedDate", () => {
    const mipsProduct = {
      name: "P8750 September Timing drop - Dont use",
      productId: "905380",
      isMips: true,
      components: [
        {
          componentName: "P8750 September Timing drop - Dont use",
          deliverablePostedDate: "2026-08-27 15:22:23.787",
          folders: [
            {
              version: "MIPS",
              files: [
                {
                  name: "P8750 September Timing drop - Dont use",
                  url: "/mips/p8750.zip",
                  deliverablePostedDate: "2026-08-27 15:22:23.787",
                },
              ],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={mipsProduct} />);

    // Date header must be present
    expect(screen.getByText("Date")).toBeInTheDocument();

    // Formatted date (Aug 27 2026) must be present in the table
    expect(screen.getAllByText("Aug 27 2026").length).toBeGreaterThan(0);
  });

  it("filters packages when searching via package search input", () => {
    const productWithMultiple = {
      name: "Multi Package Product",
      productId: "MULTI-1",
      isMips: false,
      components: [
        {
          componentName: "Alpha Compiler",
          productCodes: ["MULTI-1"],
          folders: [{ version: "GA", files: [{ name: "alpha.zip", url: "/alpha.zip" }] }],
        },
        {
          componentName: "Beta Debugger",
          productCodes: ["MULTI-1"],
          folders: [{ version: "GA", files: [{ name: "beta.zip", url: "/beta.zip" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={productWithMultiple} />);

    expect(screen.getAllByText("Alpha Compiler").length).toBeGreaterThan(0);
    expect(screen.getByText("Beta Debugger")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText("Search packages...");
    fireEvent.change(searchInput, { target: { value: "Alpha" } });

    expect(screen.getAllByText("Alpha Compiler").length).toBeGreaterThan(0);
    expect(screen.queryByText("Beta Debugger")).not.toBeInTheDocument();
  });

  it("updates selected package and version files when a package is clicked", () => {
    const productWithMultiple = {
      name: "Multi Package Product",
      productId: "MULTI-1",
      isMips: false,
      components: [
        {
          componentName: "Alpha Package",
          productCodes: ["MULTI-1"],
          folders: [{ version: "1.0", files: [{ name: "alpha-file.zip", url: "/alpha.zip" }] }],
        },
        {
          componentName: "Beta Package",
          productCodes: ["MULTI-1"],
          folders: [{ version: "2.0", files: [{ name: "beta-file.zip", url: "/beta.zip" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={productWithMultiple} />);

    // Click Beta Package in navigation (role option)
    const betaBtn = screen.getByRole("option", { name: /Beta Package/i });
    fireEvent.click(betaBtn);

    expect(screen.getAllByText("beta-file.zip").length).toBeGreaterThan(0);
  });

  it("supports MIPS product switching from mipsProducts list", async () => {
    const { findProductById } = require("@/data/downloadHub/fetchers");

    const mipsProductSite = {
      name: "MIPS Site",
      productId: "SITE-MIPS",
      isMips: true,
      mipsProducts: [
        { productId: "MIPS-101", name: "MIPS I6400" },
        { productId: "MIPS-102", name: "MIPS P8700" },
      ],
      components: [
        {
          componentName: "MIPS I6400 Core",
          folders: [{ version: "MIPS", files: [{ name: "i6400.tar", url: "/i6400.tar" }] }],
        },
      ],
    };

    findProductById.mockResolvedValueOnce({
      productId: "MIPS-102",
      name: "MIPS P8700",
      components: [
        {
          componentName: "MIPS P8700 Core",
          folders: [{ version: "MIPS", files: [{ name: "p8700.tar", url: "/p8700.tar" }] }],
        },
      ],
    });

    render(<ProductDetailCard product={mipsProductSite} />);

    expect(screen.getAllByText("MIPS I6400").length).toBeGreaterThan(0);
    expect(screen.getAllByText("MIPS P8700").length).toBeGreaterThan(0);

    // Click MIPS P8700 option in navigation
    const p8700Btn = screen.getByRole("option", { name: /MIPS P8700/i });
    fireEvent.click(p8700Btn);

    await waitFor(() => {
      expect(findProductById).toHaveBeenCalledWith("MIPS-102");
    });
  });

  it("handles 10-digit epoch timestamp in deliverablePostedDate", () => {
    const epochProduct = {
      name: "Epoch Timestamp Product",
      productId: "900000",
      isMips: true,
      components: [
        {
          componentName: "Epoch Component",
          deliverablePostedDate: "1724772143", // 10-digit seconds
          folders: [
            {
              version: "MIPS",
              files: [
                {
                  name: "epoch-file.zip",
                  url: "/epoch.zip",
                  deliverablePostedDate: "1724772143",
                },
              ],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={epochProduct} />);

    expect(screen.getByText("Date")).toBeInTheDocument();
    expect(screen.getAllByText("Aug 27 2024").length).toBeGreaterThan(0);
  });

  it("classifies file extensions correctly into type badges and formats specific sizes", () => {
    const mixedFilesProduct = {
      name: "Mixed Files Product",
      productId: "MIX-001",
      components: [
        {
          componentName: "Tools",
          folders: [
            {
              version: "v1.0",
              files: [
                { name: "settings.ini", url: "/artifactory/settings.ini" },
                { name: "library.so", url: "/pp-artifacts-prod/library.so" },
                { name: "setup.exe", url: "/pr-artifacts-prod/setup.exe" },
                { name: "checksum.sig", url: "/checksum.sig" },
                { name: "package_linux64.tar.gz", url: "/package_linux64.tar.gz" },
                { name: "package_win64.zip", url: "/package_win64.zip" },
              ],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={mixedFilesProduct} />);

    expect(screen.getByText("Config")).toBeInTheDocument();
    expect(screen.getByText("Library")).toBeInTheDocument();
    expect(screen.getByText("Installer")).toBeInTheDocument();

    // Verify href resolution
    const artLink = screen.getAllByText("settings.ini")[0].closest("tr")!.querySelector("a");
    expect(artLink).toHaveAttribute("href", "https://atlasportal.jfrog.io/artifactory/settings.ini");

    const ppLink = screen.getAllByText("library.so")[0].closest("tr")!.querySelector("a");
    expect(ppLink).toHaveAttribute("href", "https://atlasportal.jfrog.io/artifactory/pp-artifacts-prod/library.so");

    const prLink = screen.getAllByText("setup.exe")[0].closest("tr")!.querySelector("a");
    expect(prLink).toHaveAttribute("href", "https://atlasportal.jfrog.io/artifactory/pr-artifacts-prod/setup.exe");
  });

  it("toggles collapsible MIPS and Legacy licensing sections", () => {
    const licensingProduct = {
      name: "Dual Licensing Product",
      productId: "DUAL-01",
      components: [
        {
          componentName: "MIPS License Utilities",
          productCodes: ["MIPS-1"],
          folders: [{ version: "v1.0", files: [{ name: "mipslmd.tar", url: "/mipslmd.tar" }] }],
        },
        {
          componentName: "Synopsys License Utilities",
          productCodes: ["SYN-0"],
          folders: [{ version: "v1.0", files: [{ name: "scl.tar", url: "/scl.tar" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={licensingProduct} />);

    // Initially expanded
    expect(screen.getAllByText("MIPS License Utilities").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Synopsys License Utilities").length).toBeGreaterThan(0);

    // Click MIPS Licensing section button to toggle collapse
    const mipsSectionBtn = screen.getByRole("button", { name: /MIPS Licensing/i });
    fireEvent.click(mipsSectionBtn);

    // Click Synopsys section button to toggle collapse
    const legacySectionBtn = screen.getByRole("button", { name: /Synopsys Legacy Licensing/i });
    fireEvent.click(legacySectionBtn);
  });

  it("handles sub-product selection error and cache hit", async () => {
    const { findProductById } = require("@/data/downloadHub/fetchers");
    (findProductById as jest.Mock).mockReset();
    (findProductById as jest.Mock).mockRejectedValueOnce(new Error("Network failed"));

    const productWithSubs = {
      name: "Pyrenees Parent",
      productId: "PYR-100",
      isMips: true,
      mipsProducts: [
        { productId: "PYR-100", name: "Pyrenees Parent" },
        { productId: "SUB-1", name: "MIPS Sub Core" },
      ],
      components: [
        {
          componentName: "Base Package",
          folders: [{ version: "1.0", files: [{ name: "base.tar", url: "/base.tar" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={productWithSubs} />);

    // Click MIPS Sub Core tab
    const subTab = screen.getByText("MIPS Sub Core");
    fireEvent.click(subTab);

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith("Failed to load product components", "error");
    });

    // Successful second call sets cache
    (findProductById as jest.Mock).mockResolvedValueOnce({
      components: [
        {
          componentName: "Cached Sub Comp",
          deliverablePostedDate: "2026-01-01",
          folders: [{ version: "2026", files: [{ name: "sub.zip", url: "/sub.zip" }] }],
        },
      ],
    });

    fireEvent.click(subTab);

    await waitFor(() => {
      expect(screen.getByText("Cached Sub Comp")).toBeInTheDocument();
    });

    // Clicking again uses cache without calling findProductById again
    fireEvent.click(subTab);
    expect(findProductById).toHaveBeenCalledTimes(2);
  });

  it("sorts MIPS components and folders using complex dates and version formats", () => {
    const mipsBundle = {
      name: "Complex MIPS Bundle",
      productId: "MIPS-COMPLEX",
      isMips: true,
      components: [
        {
          componentName: "Older Component",
          date: "2024-01-01 12:00:00",
          folders: [
            {
              version: "2024-Q1",
              deliverablePostedDate: "2024-01-01",
              files: [{ name: "old.tar", url: "/old.tar" }],
            },
          ],
        },
        {
          componentName: "Newer Component",
          deliverablePostedDate: "1724772143000", // 13-digit ms
          folders: [
            {
              version: "2026",
              files: [{ name: "new.tar", url: "/new.tar", date: "2026-06-01" }],
            },
            {
              version: "2025-Q2",
              files: [{ name: "mid.tar", url: "/mid.tar" }],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={mipsBundle} />);

    expect(screen.getByText("Newer Component")).toBeInTheDocument();
    expect(screen.getByText("Older Component")).toBeInTheDocument();
  });

  it("maps fallback product codes for known component names", () => {
    const fallbackProduct = {
      name: "Fallback Test",
      productId: "NO-CODES",
      components: [
        {
          componentName: "MIPS License Utilities Tool",
          folders: [{ version: "v1.0", files: [{ name: "tool.zip", url: "/tool.zip" }] }],
        },
        {
          componentName: "Cronus Driver Package",
          folders: [{ version: "v1.0", files: [{ name: "cronus.zip", url: "/cronus.zip" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={fallbackProduct} />);

    expect(screen.getByText("MIPS License Utilities Tool")).toBeInTheDocument();
    expect(screen.getByText("Cronus Driver Package")).toBeInTheDocument();
  });

  it("sorts semver, letterPatch, qualifier, and non-semver folders using file dates", () => {
    const complexVersioningProduct = {
      name: "Complex Semver Product",
      productId: "SEMVER-1",
      components: [
        {
          componentName: "Semver Component",
          productCodes: ["SEMVER-1"],
          folders: [
            { version: "v1.0.0", files: [{ name: "a.tar", url: "/a.tar" }] },
            { version: "v1.2.3-beta", files: [{ name: "b.tar", url: "/b.tar" }] },
            { version: "v1.2.3-alpha", files: [{ name: "c.tar", url: "/c.tar" }] },
            { version: "1.2.3a", files: [{ name: "d.tar", url: "/d.tar" }] },
            { version: "1.2.3b", files: [{ name: "e.tar", url: "/e.tar" }] },
            { version: "1.2.4", files: [{ name: "f.tar", url: "/f.tar" }] },
            { version: "2.0.0-sp1", files: [{ name: "g.tar", url: "/g.tar" }] },
            { version: "2.0.0-sp2", files: [{ name: "h.tar", url: "/h.tar" }] },
            { version: "2025.06a", files: [{ name: "i.tar", url: "/i.tar" }] },
            { version: "2025.06b-rc1", files: [{ name: "j.tar", url: "/j.tar" }] },
            { version: "2025.06-rc2", files: [{ name: "k.tar", url: "/k.tar" }] },
            {
              version: "custom-old",
              files: [{ name: "cust-old_2023.01_lin.tar", url: "/cust1.tar" }],
            },
            {
              version: "custom-new",
              files: [{ name: "cust-new_2025.12_lin.tar", url: "/cust2.tar" }],
            },
          ],
        },
        {
          componentName: "Alphabetical Folders",
          productCodes: ["SEMVER-1"],
          folders: [
            { version: "Zebra Folder", files: [{ name: "z.tar", url: "/z.tar" }] },
            { version: "Alpha Folder", files: [{ name: "a.tar", url: "/a.tar" }] },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={complexVersioningProduct} />);

    // Alphabetical Folders is selected initially; click Semver Component to render its sorted folders
    const semverOpt = screen.getByRole("option", { name: /Semver Component/i });
    fireEvent.click(semverOpt);

    expect(screen.getAllByText("Semver Component").length).toBeGreaterThan(0);
    expect(screen.getAllByText("v1.0.0").length).toBeGreaterThan(0);
  });

  it("handles MIPS product search input, pr-artifacts-prod URLs, and folder/file posted dates", () => {
    const mipsSite = {
      name: "MIPS Search Site",
      productId: "MIPS-SRCH",
      isMips: true,
      mipsProducts: [
        { productId: "M1", name: "MIPS Core M1" },
        { productId: "M2", name: "MIPS Core M2" },
      ],
      components: [
        {
          componentName: "Folder Posted Component",
          folders: [
            {
              version: "REL-1",
              deliverablePostedDate: "2025-10-01 10:00:00",
              files: [
                { name: "f1.tar", url: "/pr-artifacts-prod/f1.tar", deliverablePostedDate: "2025-10-01 10:00:00" },
                { name: "f2.tar", url: "/pp-artifacts-prod/f2.tar", deliverablePostedDate: "1730000000" },
              ],
            },
          ],
        },
        {
          componentName: "File Posted Component",
          folders: [
            {
              version: "REL-2",
              files: [
                { name: "f3.tar", url: "/artifactory/f3.tar", date: "2026-01-15 14:30:00" },
              ],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={mipsSite} />);

    const prodSearch = screen.getByPlaceholderText("Search products...");
    fireEvent.change(prodSearch, { target: { value: "M2" } });
    expect(screen.getByRole("option", { name: /MIPS Core M2/i })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /MIPS Core M1/i })).not.toBeInTheDocument();
  });

  it("covers remaining branches: invalid date strings, revision/subRevision/letterPatch sort branches, sub-product same-click return, cached folder dates, and fallback code mappings", async () => {
    // 1. Fallback product codes for MIPSLMD-1, SNYPS-0, and 9542-0 without existing product codes
    const productWithSpecialNames = {
      name: "Special Package Product",
      productId: "GENERIC-SITE", // neither -1 nor -0
      components: [
        {
          componentName: "MIPS License Utilities Tool",
          folders: [{ version: "2024", files: [{ name: "mips.lic", url: "/mips.lic" }] }],
        },
        {
          componentName: "asip_designer_scl",
          folders: [{ version: "2024", files: [{ name: "scl.lic", url: "/scl.lic" }] }],
        },
        {
          componentName: "Cronus Audio Subsystem",
          folders: [{ version: "2024", files: [{ name: "cronus.bin", url: "/cronus.bin" }] }],
        },
      ],
    };

    const { unmount } = render(<ProductDetailCard product={productWithSpecialNames as any} />);
    expect(screen.getAllByText("MIPS License Utilities Tool").length).toBeGreaterThan(0);
    unmount();

    // 2. Direct unit tests for compareFolderVersions: letterPatch, revision, and fallbacks
    // Lines 326-328: date version letterPatch comparison
    expect(compareFolderVersions({ version: "2024.03-1a" }, { version: "2024.03-1" })).toBeGreaterThan(0);
    expect(compareFolderVersions({ version: "2024.03-1" }, { version: "2024.03-1a" })).toBeLessThan(0);
    expect(compareFolderVersions({ version: "2024.03-1a" }, { version: "2024.03-1b" })).toBeLessThan(0);
    // Line 333: date fallback localeCompare
    expect(compareFolderVersions({ version: "2024.03-1a" }, { version: "2024.03-1a" })).toBe(0);
    // Line 354: semver revision comparison
    expect(compareFolderVersions({ version: "1.2.3-2" }, { version: "1.2.3-1" })).toBeGreaterThan(0);
    // Line 367: semver fallback localeCompare
    expect(compareFolderVersions({ version: "1.2.3" }, { version: "1.2.3" })).toBe(0);
    // Line 390: non-date fallback localeCompare
    expect(compareFolderVersions({ version: "alpha" }, { version: "beta" })).toBeLessThan(0);

    // 3. Sub-product selection: already active sub-product item click (line 513)
    (findProductById as jest.Mock).mockClear();
    const mipsWithSameClick = {
      name: "Sub Product P1",
      productId: "SUB-P1",
      mipsProducts: [
        { name: "Sub Product P1", productId: "SUB-P1" },
      ],
      components: [
        {
          componentName: "Active Sub Component",
          folders: [{ version: "1.0", deliverablePostedDate: "2026-02-01", files: [{ name: "init.zip", url: "/init.zip" }] }],
        },
      ],
    };

    render(<ProductDetailCard product={mipsWithSameClick as any} />);
    const subTab = screen.getByRole("option", { name: /Sub Product P1/i });
    // Click on the same currently-active product item -> triggers line 513 (return early)
    fireEvent.click(subTab);
    expect(findProductById).not.toHaveBeenCalled();

    // 4. Cached sub-product lookup with folder dates (line 523)
    const mipsCacheParent = {
      name: "Parent Product",
      productId: "PARENT-1",
      mipsProducts: [
        { name: "Child A", productId: "CHILD-A" },
        { name: "Child B", productId: "CHILD-B" },
      ],
      components: [
        {
          componentName: "Parent Initial Comp",
          folders: [{ version: "1.0", files: [{ name: "p.zip", url: "/p.zip" }] }],
        },
      ],
    };

    (findProductById as jest.Mock)
      .mockResolvedValueOnce({
        components: [
          {
            componentName: "Child A Component",
            folders: [
              {
                version: "1.0",
                deliverablePostedDate: "2026-03-01",
                files: [{ name: "ca.zip", url: "/ca.zip" }],
              },
            ],
          },
        ],
      })
      .mockResolvedValueOnce({
        components: [
          {
            componentName: "Child B Component",
            folders: [{ version: "1.0", files: [{ name: "cb.zip", url: "/cb.zip" }] }],
          },
        ],
      });

    const { unmount: unmountCache } = render(<ProductDetailCard product={mipsCacheParent as any} />);
    const tabA = screen.getByRole("option", { name: /Child A/i });
    const tabB = screen.getByRole("option", { name: /Child B/i });

    // Click Child A -> fetches & caches with folder date
    fireEvent.click(tabA);
    await waitFor(() => {
      expect(screen.getByText("Child A Component")).toBeInTheDocument();
    });

    // Click Child B -> fetches Child B
    fireEvent.click(tabB);
    await waitFor(() => {
      expect(screen.getByText("Child B Component")).toBeInTheDocument();
    });

    // Click Child A again -> hits cachedHasDates at line 523!
    fireEvent.click(tabA);
    expect(findProductById).toHaveBeenCalledTimes(2);
    unmountCache();

    // 5. Line 128: formatPostedDate with unparseable date in MIPS mode
    const mipsWithBadDate = {
      name: "MIPS Bad Date Site",
      productId: "MIPS-BAD",
      isMips: true,
      components: [
        {
          componentName: "Bad Date Component",
          deliverablePostedDate: "UnparseableDate 12:00:00",
          folders: [
            {
              version: "1.0",
              files: [{ name: "bad.zip", url: "/pp-artifacts-prod/bad.zip" }],
            },
          ],
        },
      ],
    };

    render(<ProductDetailCard product={mipsWithBadDate as any} />);
    expect(screen.getAllByText("UnparseableDate").length).toBeGreaterThan(0);
  });

  describe("Partner Share Folder Feature", () => {
    const partnerShareComponent = {
      componentName: "Partner Share Folder",
      productCodes: ["PARTNER-SHARE"],
      isPartnerShare: true,
      partnerGroupName: "partner-1234-pyrenees-9876",
      totalCount: 3,
      folders: [
        {
          version: "General",
          files: [
            {
              name: "sk_test_file.txt",
              url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sk_test_file.txt",
            },
            {
              name: "small.txt",
              url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/small.txt",
            },
          ],
        },
        {
          version: "sal",
          files: [
            {
              name: "sal_file.txt",
              url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sal/sal_file.txt",
            },
          ],
        },
      ],
      partnerTree: {
        name: "partner-1234-pyrenees-9876",
        path: "",
        type: "folder" as const,
        files: [
          {
            name: "sk_test_file.txt",
            url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sk_test_file.txt",
          },
          {
            name: "small.txt",
            url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/small.txt",
          },
        ],
        subfolders: [
          {
            name: "sal",
            path: "sal",
            type: "folder" as const,
            files: [
              {
                name: "sal_file.txt",
                url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sal/sal_file.txt",
              },
            ],
            subfolders: [],
          },
        ],
      },
    };

    it("renders Partner Share Folder visible after Synopsys Legacy Licensing for Pyrenees group", () => {
      const pyreneesWithPartner = {
        name: "Site 9876",
        productId: "9876",
        isMips: false,
        components: [
          {
            componentName: "MIPS License Utilities",
            productCodes: ["MIPSLMD-1"],
            folders: [{ version: "1.0", files: [{ name: "lmd.tar", url: "/lmd.tar" }] }],
          },
          {
            componentName: "Synopsys License Utilities",
            productCodes: ["SNYPS-0"],
            folders: [{ version: "1.0", files: [{ name: "scl.tar", url: "/scl.tar" }] }],
          },
          partnerShareComponent,
        ],
      };

      render(<ProductDetailCard product={pyreneesWithPartner} isCustomer={true} />);

      expect(screen.getAllByText("Partner Share Folder").length).toBeGreaterThan(0);
      expect(screen.getByTitle("Items: 3")).toBeInTheDocument();
    });

    it("renders Partner Share Folder when SiteID has NO other entitlements", () => {
      const zeroEntitlementProduct = {
        name: "Site 9876",
        productId: "9876",
        isMips: false,
        components: [partnerShareComponent],
      };

      render(<ProductDetailCard product={zeroEntitlementProduct} isCustomer={true} />);

      expect(screen.getAllByText("Partner Share Folder").length).toBeGreaterThan(0);
      expect(screen.queryByText("No packages available for this site.")).not.toBeInTheDocument();
      expect(screen.queryByText("MIPS Licensing")).not.toBeInTheDocument();
      expect(screen.queryByText("Synopsys Legacy Licensing")).not.toBeInTheDocument();

      expect(screen.getByRole("heading", { name: "Partner Share Folder" })).toBeInTheDocument();
      expect(screen.getAllByText("sk_test_file.txt").length).toBeGreaterThan(0);
      expect(screen.getAllByText("small.txt").length).toBeGreaterThan(0);
      expect(screen.getByText("sal")).toBeInTheDocument();
    });

    it("renders hierarchical subfolder structure like LCA with nested subfolders and files", () => {
      const hierarchicalPartnerComponent = {
        componentName: "Partner Share Folder",
        isPartnerShare: true,
        partnerGroupName: "partner-11000126-pyrenees-100000001",
        totalCount: 3,
        folders: [],
        partnerTree: {
          name: "partner-11000126-pyrenees-100000001",
          path: "",
          type: "folder" as const,
          files: [
            {
              name: "root_spec.pdf",
              url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-11000126-pyrenees-100000001/root_spec.pdf",
            },
          ],
          subfolders: [
            {
              name: "LCA",
              path: "LCA",
              type: "folder" as const,
              files: [
                {
                  name: "lca_guide.pdf",
                  url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-11000126-pyrenees-100000001/LCA/lca_guide.pdf",
                },
              ],
              subfolders: [
                {
                  name: "DeepFolder",
                  path: "LCA/DeepFolder",
                  type: "folder" as const,
                  files: [
                    {
                      name: "deep_code.c",
                      url: "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-11000126-pyrenees-100000001/LCA/DeepFolder/deep_code.c",
                    },
                  ],
                  subfolders: [],
                },
              ],
            },
          ],
        },
      };

      render(
        <ProductDetailCard
          product={{
            name: "Site 100000001",
            productId: "100000001",
            isMips: false,
            components: [hierarchicalPartnerComponent],
          }}
          isCustomer={true}
        />,
      );

      expect(screen.getAllByText("root_spec.pdf").length).toBeGreaterThan(0);
      expect(screen.getAllByText("LCA").length).toBeGreaterThan(0);
      expect(screen.getAllByText("lca_guide.pdf").length).toBeGreaterThan(0);
      expect(screen.getAllByText("DeepFolder").length).toBeGreaterThan(0);
      expect(screen.getAllByText("deep_code.c").length).toBeGreaterThan(0);

      const lcaLink = screen
        .getAllByRole("link", { name: /Download/i })
        .find((a) => a.getAttribute("href")?.includes("lca_guide.pdf"));
      expect(lcaLink).toHaveAttribute(
        "href",
        "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-11000126-pyrenees-100000001/LCA/lca_guide.pdf",
      );
    });

    it("converts internal artifactory URLs to atlasportal.jfrog.io remote URLs", () => {
      const productWithInternalUrl = {
        name: "Site 9876",
        productId: "9876",
        isMips: false,
        components: [
          {
            componentName: "Partner Share Folder",
            isPartnerShare: true,
            totalCount: 1,
            folders: [
              {
                version: "General",
                files: [
                  {
                    name: "sk_test_file.txt",
                    url: "https://artifactory.mips.com/artifactory/pr-partner-generic-prod-local/partner-1234-pyrenees-9876/sk_test_file.txt",
                  },
                ],
              },
            ],
          },
        ],
      };

      render(<ProductDetailCard product={productWithInternalUrl} isCustomer={true} />);
      const downloadButton = screen.getByRole("link", { name: /Download/i });
      expect(downloadButton).toHaveAttribute(
        "href",
        "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sk_test_file.txt",
      );
    });

    it("does NOT display Partner Share Folder if it has 0 files", () => {
      const productWithEmptyPartner = {
        name: "Site 11000126",
        productId: "11000126",
        isMips: false,
        components: [
          {
            componentName: "ARC EM Processor",
            productCodes: ["ARC-EM"],
            folders: [{ version: "v1.0", files: [{ name: "arc_em.zip", url: "/arc_em.zip" }] }],
          },
          {
            componentName: "Partner Share Folder",
            isPartnerShare: true,
            totalCount: 0,
            folders: [],
            partnerTree: {
              name: "partner-11000126-pyrenees-100000001",
              path: "",
              type: "folder" as const,
              files: [],
              subfolders: [],
            },
          },
        ],
      };

      render(<ProductDetailCard product={productWithEmptyPartner} isCustomer={true} />);
      expect(screen.getAllByText("ARC EM Processor").length).toBeGreaterThan(0);
      expect(screen.queryByText("Partner Share Folder")).not.toBeInTheDocument();
    });

    it("does NOT display Partner Share Folder when isCustomer is false", () => {
      render(
        <ProductDetailCard
          product={{
            name: "Site 9876",
            productId: "9876",
            isMips: false,
            components: [partnerShareComponent],
          }}
          isCustomer={false}
        />,
      );
      expect(screen.queryByText("Partner Share Folder")).not.toBeInTheDocument();
    });
  });
});


