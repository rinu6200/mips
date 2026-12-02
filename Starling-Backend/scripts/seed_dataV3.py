"""
Seed sample data into both DynamoDB tables.

Usage:
    python scripts/seed_dataV3.py --test-products                       # seed test products only
    python scripts/seed_dataV3.py --parse-products path/to/file.xlsx    # Excel → products JSON
    python scripts/seed_dataV3.py --parse-components path/to/file.xlsx  # Excel → components JSON
    python scripts/seed_dataV3.py --load-products                       # products JSON → DB
    python scripts/seed_dataV3.py --load-components                     # components JSON → DB
    python scripts/seed_dataV3.py --seed-lmd                            # seed LMD component with MIPSLMD/SNYPS tools
"""
import re
import sys
import json
import argparse
from pathlib import Path

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv
load_dotenv(ROOT / ".env.local")

from services.product_downloads_repo import get_product_downloads_repo
from services.component_files_repo import get_component_files_repo



def _sanitize_friendly_name(name: str) -> str:
    """Convert component name to friendly_name format.
    e.g. 'ASIP Designer [SCL]' -> 'ASIP_Designer_SCL'
         'ASIP Programmer ADSP1 (Cirrus)' -> 'ASIP_Programmer_ADSP1_Cirrus'
    """
    # Remove brackets [] and parentheses () but keep their content
    name = name.replace("[", "").replace("]", "")
    name = name.replace("(", "").replace(")", "")
    # Replace spaces and  underscores with single underscore
    name = re.sub(r'[\s]+', '_', name.strip())
    # Remove any trailing/leading underscores
    name = name.strip('_')
    return name



def parse_products_to_json(excel_path: str, output_path: str = None):
    """
    Parse Excel file (sheets: ARC, ASIP) and write products to JSON.
    Columns: product_id, product_name, product_description, product_line, product_family, components
    """
    from openpyxl import load_workbook

    if output_path is None:
        output_path = str(ROOT / "data" / "product_component_map.json")

    wb = load_workbook(excel_path, read_only=True, data_only=True)
    products = []

    sheets_to_read = ["ARC", "ASIP"]

    # Column index (0-based) for the components field per sheet
    COMPONENTS_COLUMN = {
        "ARC": 6,    # col 7
        "ASIP": 7,   # col 8
    }

    for sheet_name in sheets_to_read:
        if sheet_name not in wb.sheetnames:
            print(f"  [WARNING] Sheet '{sheet_name}' not found in Excel, skipping.")
            continue

        ws = wb[sheet_name]
        rows = list(ws.iter_rows(min_row=2, values_only=True))  # skip header row
        print(f"  Reading sheet '{sheet_name}': {len(rows)} row(s)")

        for row in rows:
            if not row or not row[0]:
                continue  # skip empty rows

            product_id = str(row[0]).strip() if row[0] else ""
            product_name = str(row[1]).strip() if row[1] else ""
            product_description = str(row[2]).strip() if row[2] else ""
            product_line = str(row[3]).strip() if row[3] else ""
            product_family = str(row[4]).strip() if row[4] else ""

            # Components column varies per sheet
            comp_col = COMPONENTS_COLUMN.get(sheet_name, 6)
            raw_components = str(row[comp_col]).strip() if len(row) > comp_col and row[comp_col] else ""
            components = [c.strip() for c in raw_components.split(",") if c.strip()]

            products.append({
                "product_id": product_id,
                "product_name": product_name,
                "product_description": product_description,
                "product_line": product_line,
                "product_family": product_family,
                "components": components,
            })

    wb.close()

    # Write to JSON
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(products, f, indent=2, ensure_ascii=False)

    print(f"\nParsed {len(products)} product(s) → {output_path}")


def parse_components_to_json(excel_path: str, output_path: str = None):
    """
    Parse Excel file (sheet: Components) and write components to JSON.
    Columns: componentId (col1), component_friendly_name (col2)
    """
    from openpyxl import load_workbook

    if output_path is None:
        output_path = str(ROOT / "data" / "components.json")

    wb = load_workbook(excel_path, read_only=True, data_only=True)

    if "Components" not in wb.sheetnames:
        print("  [ERROR] Sheet 'Components' not found in Excel.")
        wb.close()
        return

    ws = wb["Components"]
    rows = list(ws.iter_rows(min_row=2, values_only=True))  # skip header
    print(f"  Reading sheet 'Components': {len(rows)} row(s)")

    components = []
    for row in rows:
        if not row or not row[0]:
            continue

        component_id = str(row[0]).strip()
        raw_name = str(row[1]).strip() if row[1] else ""
        friendly_name = _sanitize_friendly_name(raw_name)

        components.append({
            "componentId": component_id,
            "component_friendly_name": friendly_name,
        })

    wb.close()

    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(components, f, indent=2, ensure_ascii=False)

    print(f"\nParsed {len(components)} component(s) → {output_path}")


def load_products_json_to_db(json_path: str = None):
    """Load products from JSON file into DynamoDB (batch writes of 25)."""
    if json_path is None:
        json_path = str(ROOT / "data" / "product_component_map.json")

    if not Path(json_path).exists():
        print(f"[ERROR] File not found: {json_path}")
        print("  Run --parse-products first to generate the JSON file.")
        sys.exit(1)

    try:
        with open(json_path, "r", encoding="utf-8") as f:
            products = json.load(f)
    except json.JSONDecodeError as e:
        print(f"[ERROR] Failed to parse JSON from {json_path}: {e}")
        sys.exit(1)
    except OSError as e:
        print(f"[ERROR] Could not read file {json_path}: {e}")
        sys.exit(1)

    product_repo = get_product_downloads_repo()
    written = product_repo.batch_upsert_items(products)

    print(f"\nProducts: {written} upserted (batch) from {json_path}.\n")


def load_components_json_to_db(json_path: str = None):
    """Load components from JSON file into DynamoDB components table (batch writes of 25)."""
    if json_path is None:
        json_path = str(ROOT / "data" / "components.json")

    if not Path(json_path).exists():
        print(f"[ERROR] File not found: {json_path}")
        print("  Run --parse-components first to generate the JSON file.")
        sys.exit(1)

    try:
        with open(json_path, "r", encoding="utf-8") as f:
            components = json.load(f)
    except json.JSONDecodeError as e:
        print(f"[ERROR] Failed to parse JSON from {json_path}: {e}")
        sys.exit(1)
    except OSError as e:
        print(f"[ERROR] Could not read file {json_path}: {e}")
        sys.exit(1)

    component_repo = get_component_files_repo()
    written = component_repo.batch_upsert_items(components)

    print(f"\nComponents: {written} upserted (batch) from {json_path}.\n")


def seed_lmd_component():
    """Seed the LMD component (componentId 193) with nested tool->platform->files structure."""
    component_repo = get_component_files_repo()

    lmd_component = {
        "componentId": "195",
        "component_friendly_name": "LMD",
        "file_metadata": {
            "folders": {
                "MIPSLMD": {},
                "SNYPS": {}
            }
        }
    }

    component_repo.upsert_item(lmd_component)
    print(f"  Upserted LMD component (componentId: 195)")
    print(f"  Tools: MIPSLMD, SNYPS")


def seed_test_products():
    product_repo = get_product_downloads_repo()
    all_products = [
        {
            "product_id": "Test-H274-0",
            "product_name": "DW ARC MetaWare MX Development Toolkit",
            "product_line": "ARC-AI",
            "product_family": "NPX",
            "product_description": "The MetaWare MX Development Toolkit is a complete suite of tools for programming the ARC processors, specifically the ARC VPX and ARC NPX processors. The product provides a modular solution to accelerate embedded, DSP, Machine Learning and Vision applications.",
            "components": ["63", "66"]
        },
        {
            "product_id": "Test-J193-0",
            "product_name": "DWC AI Data Compression Option for NPX",
            "product_line": "ARC-AI",
            "product_family": "NPX",
            "product_description": "AI Data Compression Option for NPX",
            "components": ["70"]
        },
        {
            "product_id": "Test-A434-0",
            "product_name": "ASIP Designer",
            "product_line": "ASIP",
            "product_family": "ASIP Designer",
            "product_description": "ASIP Designer, ASIP RTL and SDK development, floating license",
            "components": ["114"]
        },
        {
            "product_id": "Test-B754-0",
            "product_name": "DWC ARC EM ESP Option",
            "product_line": "ARC-Classic",
            "product_family": "EM",
            "product_description": "and remote attacks",
            "components": ["37"]
        },
        {
            "product_id": "Test-7451-0",
            "product_name": "DWC Sensor IP Subsystem w/ EM4",
            "product_line": "ARC-Classic",
            "product_family": "EM",
            "product_description": "The Smart Sensor <(>&<)> Control IP Subsystem w/ EM4 is an integrated, hardware and software IP solution for a range of sensor and embedded control applications. It consists of a ARC® EM4, tightly coupled peripherals, hardware accelerators, a software library of DSP functions and I/O drivers.",
            "components": ["16", "79"]
        },
        {
            "product_id": "Test-C769-0",
            "product_name": "DWC Vector FPU Option for EV and VPX",
            "product_line": "ARC-DSP",
            "product_family": "VPX",
            "product_description": "Vector Floating Point Unit Option for Vector DSP (VPX or EV)",
            "components": ["113"]
        },
        {
            "product_id": "Test-F940-0",
            "product_name": "DWC ARC VPX2x2 DSP",
            "product_line": "ARC-DSP",
            "product_family": "VPX",
            "product_description": "128-bit Vector DSP IP, Dual Core",
            "components": ["16", "89"]
        },
        {
            "product_id": "Test-G753-0",
            "product_name": "DWC ARC EM Performance Option",
            "product_line": "ARC-Classic",
            "product_family": "EM",
            "product_description": "Coarse Grained Multithreading & Wide DMI",
            "components": ["37"]
        },

    ]

    for product in all_products:
        product_repo.upsert_item(product)
        print(f"  Upserted: {product['product_id']} - {product['product_name']}")
    print(f"\nProducts: {len(all_products)} upserted (create or update).\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed test data into DynamoDB")
   
    parser.add_argument("--test-products", action="store_true", help="Seed test products only")
    parser.add_argument("--seed-lmd", action="store_true", help="Seed LMD component (componentId 193) with MIPSLMD/SNYPS")

    parser.add_argument("--parse-products", metavar="FILE",
                        help="Parse Excel file (products) to JSON. E.g. --parse-products data/products.xlsx")
    
    parser.add_argument("--parse-components", metavar="FILE",
                        help="Parse Excel file (Components sheet) to components.json. E.g. --parse-components data/Product_Component_Map.xlsx")
    
    parser.add_argument("--load-products", nargs="?", const=str(ROOT / "data" / "product_component_map.json"), metavar="FILE",
                        help="Load products from JSON into DB. Defaults to data/product_component_map.json")
    
    parser.add_argument("--load-components", nargs="?", const=str(ROOT / "data" / "components.json"), metavar="FILE",
                        help="Load components from JSON into DB. Defaults to data/components.json")
    
    args = parser.parse_args()

    if args.parse_components:
        print("=== Parsing Components from Excel to JSON ===")
        parse_components_to_json(args.parse_components)
    elif args.parse_products:
        print("=== Parsing Products Excel to JSON ===")
        parse_products_to_json(args.parse_products)
    elif args.load_products:
        print("=== Loading Products JSON to DB ===")
        load_products_json_to_db(args.load_products)
    elif args.load_components:
        print("=== Loading Components JSON to DB ===")
        load_components_json_to_db(args.load_components)
    elif args.seed_lmd:
        print("=== Seeding LMD Component ===")
        seed_lmd_component()
    elif args.test_products:
        print("=== Seeding Test Products ===")
        seed_test_products()
