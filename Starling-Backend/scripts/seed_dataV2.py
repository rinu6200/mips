"""
Seed sample data into the starling-product-downloads DynamoDB table.

Usage:
    python scripts/seed_product_downloads.py
"""

import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv
load_dotenv(ROOT / ".env.local")

from services.product_downloads_repo import get_product_downloads_repo


# v1 data loaded from excel
# SAMPLE_DATA = [
#     {
#         "product_id": "A434-0",
#         "product_name": "ASIP Designer",
#         "product_line": "ASIP",
#         "product_family": "ASIP Designer",
#         "product_description": "ASIP Designer, ASIP RTL and SDK development, floating license",
#         "download_friendly_name": "ASIP Designer",
#         "artifactory_path": "/artifacts/asip/asip-designer/A434-0",
#     },
#     {
#         "product_id": "A439-0",
#         "product_name": "ASIP Designer-NamedUser",
#         "product_line": "ASIP",
#         "product_family": "ASIP Designer",
#         "product_description": "ASIP Designer, ASIP RTL and SDK development, 1 named user",
#         "download_friendly_name": "ASIP Designer-NamedUser",
#         "artifactory_path": "/artifacts/asip/asip-designer/A439-0",
#     },
#     {
#         "product_id": "H021-0",
#         "product_name": "DWC ARC NPX6-4K NPU",
#         "product_line": "ARC-AI",
#         "product_family": "NPX",
#         "product_description": "A Neural Processing Unit providing 4096 MACs/cycle of performance for AI applications",
#         "download_friendly_name": "DWC ARC NPX6-4K NPU",
#         "artifactory_path": "/artifacts/arc-ai/npx/H021-0",
#     },
#     {
#         "product_id": "H032-0",
#         "product_name": "DWC ARC NPX6-4KFS NPU",
#         "product_line": "ARC-AI",
#         "product_family": "NPX",
#         "product_description": "Enhanced Neural Processing Unit (Functional Safety) for safety critical applications requiring ASIL-B or D compliance providing 4096 MACs/cycle of performance for AI applications",
#         "download_friendly_name": "DWC ARC NPX6-4KFS NPU",
#         "artifactory_path": "/artifacts/arc-ai/npx/H032-0",
#     },
#     {
#         "product_id": "H557-0",
#         "product_name": "DWC ARC NPX6-1K NPU",
#         "product_line": "ARC-AI",
#         "product_family": "NPX",
#         "product_description": "A Neural Processing Unit providing 1024 MACs/cycle of performance for AI applications",
#         "download_friendly_name": "DWC ARC NPX6-1K NPU",
#         "artifactory_path": "/artifacts/arc-ai/npx/H557-0"
#     },
#     {
#         "product_id": "H588-0",
#         "product_name": "DWC ARC NPX6-1KFS NPU",
#         "product_line": "ARC-AI",
#         "product_family": "NPX",
#         "product_description": "Enhanced Neural Processing Unit (Functional Safety) for safety critical applications requiring ASIL-B or D compliance providing 1024 MACs/cycle of performance for AI applications.",
#         "download_friendly_name": "DWC ARC NPX6-1KFS NPU",
#         "artifactory_path": "/artifacts/arc-ai/npx/H588-0",
#     },
#     {
#         "product_id": "A442-0",
#         "product_name": "ASIP Programmer Flex-NamedUser",
#         "product_line": "ASIP",
#         "product_family": "ASIP Programmer",
#         "product_description": "ASIP Programmer Flex, SDK that reads in any binary designed with ASIP Designer, 1 named user",
#         "download_friendly_name": "ASIP Programmer Flex-NamedUser",
#         "artifactory_path": "/artifacts/asip/asip-programmer/A442-0",
#     },
#     {
#         "product_id": "4794-0",
#         "product_name": "DWC ARC 770D Core",
#         "product_line": "ARC-Classic",
#         "product_family": "v1",
#         "product_description": "ARC 770D 32-bit microprocessor for Host applications has special features that accelerate Linux and Android performance includes all ARC 750 features Cache, MMU, DSP, FPU, CCM, multipliers, custom instructions interfaces: BVCI, AHB, AXI",
#         "download_friendly_name": "DWC ARC 770D Core",
#         "artifactory_path": "/artifacts/arc-classic/v1/4794-0",
#     },
#     {
#         "product_id": "7849-0",
#         "product_name": "DWC ARC HS36 Core",
#         "product_line": "ARC-Classic",
#         "product_family": "HS",
#         "product_description": "The ARC HS36 is a high performance CPU Core targeted at high end embedded applications like Storage SSDs. The HS36 features close coupled memories, caches and has optional RTT, FPU and MPU.",
#         "download_friendly_name": "DWC ARC HS36 Core",
#         "artifactory_path": "/artifacts/arc-classic/hs/7849-0",
#     },
#     {
#         "product_id": "8022-0",
#         "product_name": "DWC ARC 601 Core",
#         "product_line": "ARC-Classic",
#         "product_family": "v1",
#         "product_description": "ARC 601 32-bit microprocessor 5-stage pipeline the smallest ARC processor - 24-bit program counter, 8 interrupts close coupled memory, optional multiplier, and support for custom instructions supported bus interfaces: BVCI, AHB, AXI",
#         "download_friendly_name": "DWC ARC 601 Core",
#         "artifactory_path": "/artifacts/arc-classic/v1/8022-0",
#     },
#     {
#         "product_id": "9169-0",
#         "product_name": "DWC ARC EM4 Core",
#         "product_line": "ARC-Classic",
#         "product_family": "EM",
#         "product_description": "ARC EM4 32-bit Processor core based on ARCv2 ISA. It features high performance efficiency, 240 interrupts, close coupled memory, optional multipliers, support for custom instructions, AHB, AHB-Lite or BVCI bus interfaces and multi-core JTAG debug",
#         "download_friendly_name": "DWC ARC EM4 Core",
#         "artifactory_path": "/artifacts/arc-classic/em/9169-0",
#     },
#     {
#         "product_id": "C210-0",
#         "product_name": "DWC ARC SEM110LAL",
#         "product_line": "ARC-Classic",
#         "product_family": "SEM",
#         "product_description": "Limited architecture license for SEM110",
#         "download_friendly_name": "DWC ARC SEM110LAL",
#         "artifactory_path": "/artifacts/arc-classic/sem/C210-0",
#     },
#     {
#         "product_id": "G754-0",
#         "product_name": "DWC ARC SEM130FS Core SCC",
#         "product_line": "ARC-Classic",
#         "product_family": "SEM",
#         "product_description": "ARC SEM130FS Safety & Security Processor",
#         "download_friendly_name": "DWC ARC SEM130FS Core SCC",
#         "artifactory_path": "/artifacts/arc-classic/sem/G754-0",
#     },
#     {
#         "product_id": "E831-0",
#         "product_name": "DWC ARC VPX5 DSP",
#         "product_line": "ARC-DSP",
#         "product_family": "VPX",
#         "product_description": "512-bit Vector DSP IP, Single Core",
#         "download_friendly_name": "DWC ARC VPX5 DSP",
#         "artifactory_path": "/artifacts/arc-dsp/vpx/E831-0",
#     },
#     {
#         "product_id": "E832-0",
#         "product_name": "DWC ARC VPX5FS DSP",
#         "product_line": "ARC-DSP",
#         "product_family": "VPX",
#         "product_description": "512-bit Vector DSP IP, Single Core with Functional Safety",
#         "download_friendly_name": "DWC ARC VPX5FS DSP",
#         "artifactory_path": "/artifacts/arc-dsp/vpx/E832-0",
#     },
#     {
#         "product_id": "F939-0",
#         "product_name": "DWC ARC VPX2 DSP",
#         "product_line": "ARC-DSP",
#         "product_family": "VPX",
#         "product_description": "128-bit Vector DSP IP, Single Core",
#         "download_friendly_name": "DWC ARC VPX2 DSP",
#         "artifactory_path": "/artifacts/arc-dsp/vpx/F939-0",
#     },
#     {
#         "product_id": "F941-0",
#         "product_name": "DWC ARC VPX2FS DSP",
#         "product_line": "ARC-DSP",
#         "product_family": "VPX",
#         "product_description": "128-bit Vector DSP IP, Single Core with Functional Safety",
#         "download_friendly_name": "DWC ARC VPX2FS DSP",
#         "artifactory_path": "/artifacts/arc-dsp/vpx/F941-0",
#     },
#     {
#         "product_id": "I803-0",
#         "product_name": "DWC ARC-V RHX-110-FS Core",
#         "product_line": "ARC-V",
#         "product_family": "RHX",
#         "product_description": "ARC-V RHX-110-FS with ASIL-B and ASIL-D support for functional safety applications",
#         "download_friendly_name": "DWC ARC-V RHX-110-FS Core",
#         "artifactory_path": "/artifacts/arc-v/rhx/I803-0",
#     },
#     {
#         "product_id": "J473-0",
#         "product_name": "DWC ARC-V RPX-105 Core",
#         "product_line": "ARC-V",
#         "product_family": "RPX",
#         "product_description": "ARC-V RPX-105 64-bit multi-core host processor",
#         "download_friendly_name": "DWC ARC-V RPX-105 Core",
#         "artifactory_path": "/artifacts/arc-v/rpx/J473-0",
#     },
#     {
#         "product_id": "J491-0",
#         "product_name": "DWC ARC-V RHX-100 Core",
#         "product_line": "ARC-V",
#         "product_family": "RHX",
#         "product_description": "ARC-V RHX-100 real-time processor",
#         "download_friendly_name": "DWC ARC-V RHX-100 Core",
#         "artifactory_path": "/artifacts/arc-v/rhx/J491-0",
#     },
#     {
#         "product_id": "J676-0",
#         "product_name": "DWC ARC-V RHX-116-FS Core",
#         "product_line": "ARC-V",
#         "product_family": "RHX",
#         "product_description": "ARC-V RHX-116-FS safety-enabled, multi-core real-time processor",
#         "download_friendly_name": "DWC ARC-V RHX-116-FS Core",
#         "artifactory_path": "/artifacts/arc-v/rhx/J676-0",
#     },
#     {
#         "product_id": "7908-0",
#         "product_name": "Processor Designer Design Seat",
#         "product_line": "ASIP",
#         "product_family": "ASIP Designer",
#         "product_description": "Processor Designer base seat, includes architecture specification and SW tools generation.",
#         "download_friendly_name": "Processor Designer Design Seat",
#         "artifactory_path": "/artifacts/asip/asip-designer/7908-0",
#     },
# ]


# v2
SAMPLE_DATA = [
    {
        "product_id": "Test-K563-0",
        "product_name": "DWC ARC-V RMX-700 Core",
        "product_line": "ARC-V",
        "product_family": "RMX",
        "product_description": "ARC-V RMX-700 efficient embedded processor",
        "downloads": [
            {
                "name": "ARC-V",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_ARC-V_RMX-700_Core/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-9171-0",
        "product_name": "DWC SmaRT Option ARC EM Cores",
        "product_line": "ARC-Classic",
        "product_family": "EM",
        "product_description": "Optional Real-time Trace debug for ARC EM family microprocessors easier debugging of programs written for ARC processors - separately licensed for processor cores",
        "downloads": [
            {
                "name": "ARC-Classic",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_SmaRT_Option_ARC_EM_Cores/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-J694-0",
        "product_name": "DWC ARC-V RPX-105V Core",
        "product_line": "ARC-V",
        "product_family": "RPX",
        "product_description": "ARC-V RPX-105V 64-bit multi-core host processor",
        "downloads": [
            {
                "name": "ARC-V",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_ARC-V_RPX-105V_Core/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-7451-0",
        "product_name": "DWC Sensor IP Subsystem w/ EM4",
        "product_line": "ARC-Classic",
        "product_family": "EM",
        "product_description": "The Smart Sensor <(>&<)> Control IP Subsystem w/ EM4 is an integrated, hardware and software IP solution for a range of sensor and embedded control applications. It consists of a ARC® EM4, tightly coupled peripherals, hardware accelerators, a software library of DSP functions and I/O drivers.",
        "downloads": [
            {
                "name": "ARC-Classic",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_Sensor_IP_Subsystem_w_EM4/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-C769-0",
        "product_name": "DWC Vector FPU Option for EV and VPX",
        "product_line": "ARC-DSP",
        "product_family": "VPX",
        "product_description": "Vector Floating Point Unit Option for Vector DSP (VPX or EV)",
        "downloads": [
            {
                "name": "ARC-DSP",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_Vector_FPU_Option_for_EV_and_VPX/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-J692-0",
        "product_name": "DWC ARC-V RPX-100 Core",
        "product_line": "ARC-V",
        "product_family": "RPX",
        "product_description": "ARC-V RPX-100 64-bit single-core host processor",
        "downloads": [
            {
                "name": "ARC-V",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_ARC-V_RPX-100_Core/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-J474-0",
        "product_name": "DWC ARC-V RHX-105 Core",
        "product_line": "ARC-V",
        "product_family": "RHX",
        "product_description": "ARC-V RHX-105 real-time multi-core processor",
        "downloads": [
            {
                "name": "ARC-V",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_ARC-V_RHX-105_Core/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-K361-0",
        "product_name": "DWC ARC-V Crypto add-on for RMX",
        "product_line": "ARC-V",
        "product_family": "RMX",
        "product_description": "ARC-V RMX Crypto pack add-on consisting of both scalar and vector (Only RMX-500 and beyond) RISC-V crypto extensions",
        "downloads": [
            {
                "name": "ARC-V",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_ARC-V_Crypto_add-on_for_RMX/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-H274-0",
        "product_name": "DW ARC MetaWare MX Development Toolkit",
        "product_line": "ARC-AI",
        "product_family": "NPX",
        "product_description": "The MetaWare MX Development Toolkit is a complete suite of tools for programming the ARC processors, specifically the ARC VPX and ARC NPX processors. The product provides a modular solution to accelerate embedded, DSP, Machine Learning and Vision applications.",
        "downloads": [
            {
                "name": "ARC-AI",
                "path": "/pr-releases-ga-test/H274-0/GA",
            }
        ],
    },
    {
        "product_id": "Test-J193-0",
        "product_name": "DWC AI Data Compression Option for NPX",
        "product_line": "ARC-AI",
        "product_family": "v1",
        "product_description": "AI Data Compression Option for NPX",
        "downloads": [
            {
                "name": "ARC-AI",
                "path": "/pr-releases-ga-test/J193-0/GA",
            }
        ],
    },
    {
        "product_id": "Test-B754-0",
        "product_name": "DWC ARC EM ESP Option",
        "product_line": "ARC-Classic",
        "product_family": "EM",
        "product_description": "and remote attacks",
        "downloads": [
            {
                "name": "ARC-Classic",
                "path": "/pr-releases-ga-test/B754-0/GA",
            }
        ],
    },
    {
        "product_id": "Test-A434-0",
        "product_name": "ASIP Designer",
        "product_line": "ASIP",
        "product_family": "ASIP Designer",
        "product_description": "ASIP Designer, ASIP RTL and SDK development, floating license",
        "downloads": [
            {
                "name": "ASIP",
                "path": "/pr-releases-ga-test/IP/Interface_IP/ASIP_Designer/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-G753-0",
        "product_name": "DWC ARC EM Performance Option",
        "product_line": "ARC-Classic",
        "product_family": "EM",
        "product_description": "Coarse Grained Multithreading & Wide DMI",
        "downloads": [
            {
                "name": "ARC-Classic",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_ARC_EM_Performance_Option/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-J708-0",
        "product_name": "DWC ARC VPX6x4FS DSP",
        "product_line": "ARC-DSP",
        "product_family": "VPX",
        "product_description": "1024-bit Vector DSP IP, Quad Core with Functional Safety",
        "downloads": [
            {
                "name": "ARC-DSP",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_ARC_VPX6x4FS_DSP/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "Test-F940-0",
        "product_name": "DWC ARC VPX2x2 DSP",
        "product_line": "ARC-DSP",
        "product_family": "VPX",
        "product_description": "128-bit Vector DSP IP, Dual Core",
        "downloads": [
            {
                "name": "ARC-DSP",
                "path": "/pr-releases-ga-test/IP/Interface_IP/DWC_ARC_VPX2x2_DSP/GA/pngwing.com.png",
            }
        ],
    },
    {
        "product_id": "A434-0",
        "product_name": "ASIP Designer",
        "product_line": "ASIP",
        "product_family": "ASIP Designer",
        "product_description": "ASIP Designer, ASIP RTL and SDK development, floating license",
        "downloads": [
            {"name": "ASIP Designer", "path": "/artifacts/asip/asip-designer/A434-0"},
            {"name": "ASIP Designer Alt", "path": "/artifacts/asip/asip-designer/A434-1"}
        ]
    },
]





def seed():
    repo = get_product_downloads_repo()
    for item in SAMPLE_DATA:
        # repo.create_item(item)
        # print(f"Inserted: {item['product_id']} - {item['download_friendly_name']}")
        repo.upsert_item(item)
        # print(f"Inserted: {item['product_id']} - {item['download_friendly_name']}")

    print(f"\nDone. {len(SAMPLE_DATA)} items inserted.")


if __name__ == "__main__":
    seed()
