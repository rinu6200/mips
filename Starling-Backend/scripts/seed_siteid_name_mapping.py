"""
Seed script for starling-siteid-name-mapping DynamoDB table.

Reads an Excel file with columns:
  A: End Customer|Account (child ID) — may be empty
  B: End Customer|AccountName (child name) — may be empty
  C: Partner Tier 1|Account (parent ID)
  D: Partner Tier 1|AccountName (parent name)

Logic:
  - If child ID (col A) is present: insert child record with parentId pointing to col C
  - Always insert/update the parent record (col C) without a parentId

Usage:
  python scripts/seed_siteid_name_mapping.py --file data/siteid_mapping.xlsx
  python scripts/seed_siteid_name_mapping.py --file data/siteid_mapping.xlsx --dry-run
  python scripts/seed_siteid_name_mapping.py --file data/siteid_mapping.xlsx --sheet "Sheet1"
  python scripts/seed_siteid_name_mapping.py --file data/siteid_mapping.xlsx --sheet "Sheet1" --dry-run
  python scripts/seed_siteid_name_mapping.py --sample --dry-run
  python scripts/seed_siteid_name_mapping.py --sample
"""

import argparse
import sys
from pathlib import Path

# Add project root to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parent.parent / ".env.local")

from openpyxl import load_workbook
from services.siteid_name_mapping_repo import get_siteid_name_mapping_repo
from utils.logger import logger


def load_excel(file_path: str, sheet_name: str = "Logo - Site Mapping in DynamoDB") -> list:
    """Read the Excel file from the specified sheet and return rows as list of tuples."""
    wb = load_workbook(file_path, read_only=True, data_only=True)
    if sheet_name not in wb.sheetnames:
        raise ValueError(f"Sheet '{sheet_name}' not found. Available: {wb.sheetnames}")
    ws = wb[sheet_name]
    rows = []
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0:
            continue  # Skip header row
        rows.append(row)
    wb.close()
    return rows


def seed_from_rows(rows: list, dry_run: bool = False):
    """
    Process each row and upsert records into DynamoDB.
    Row format: (col_A, col_B, col_C, col_D, ...)
    """
    repo = get_siteid_name_mapping_repo()

    # Track what we've already written to avoid duplicate puts
    written_ids = set()
    parent_count = 0
    child_count = 0
    skipped = 0

    for row in rows:
        # Columns: A=child_id, B=child_name, C=parent_id, D=parent_name
        child_id = str(row[0] or "").strip() if len(row) > 0 and row[0] else ""
        child_name = str(row[1] or "").strip() if len(row) > 1 and row[1] else ""
        parent_id = str(row[2] or "").strip() if len(row) > 2 and row[2] else ""
        parent_name = str(row[3] or "").strip() if len(row) > 3 and row[3] else ""

        # Skip rows with no parent ID
        if not parent_id:
            skipped += 1
            continue

        # Upsert parent record (no parentId — explicitly set to None)
        if parent_id not in written_ids:
            parent_item = {
                "id": parent_id,
                "name": parent_name,
                "parentId": None,
            }
            if dry_run:
                logger.info(f"[DRY RUN] Would write parent: {parent_item}")
            else:
                repo.table.put_item(Item=parent_item)
            written_ids.add(parent_id)
            parent_count += 1

        # Upsert child record (with parentId) if child ID exists
        if child_id:
            child_item = {
                "id": child_id,
                "name": child_name,
                "parentId": parent_id,
            }
            if child_id not in written_ids:
                if dry_run:
                    logger.info(f"[DRY RUN] Would write child: {child_item}")
                else:
                    repo.table.put_item(Item=child_item)
                written_ids.add(child_id)
                child_count += 1
            else:
                skipped += 1

    return parent_count, child_count, skipped


def seed_sample_data(dry_run: bool = False):
    """Insert sample/test data directly into DynamoDB."""
    repo = get_siteid_name_mapping_repo()

    sample_data = [
        {"id": "GFTEST100001", "name": "Globalfoundries-InternalOnly", "parentId": None},
        {"id": "T-1000", "name": "Test Account", "parentId": None},
        {"id": "T-ABC", "name": "Test Account ABC", "parentId": "T-1000"},
        {"id": "T-DEF", "name": "Test Account DEF", "parentId": "T-1000"},
        {"id": "T-GHI", "name": "Test Account GHI", "parentId": "T-1000"},
        {"id": "T-JKL", "name": "Test Account JKL", "parentId": "T-1000"},
    ]

    for item in sample_data:
        if dry_run:
            logger.info(f"[DRY RUN] Would write: {item}")
        else:
            repo.table.put_item(Item=item)

    print(f"{'[DRY RUN] ' if dry_run else ''}Inserted {len(sample_data)} sample record(s)")


def main():
    parser = argparse.ArgumentParser(description="Seed siteid-name-mapping table from Excel")
    parser.add_argument("--file", help="Path to Excel file (.xlsx)")
    parser.add_argument("--sheet", default="Logo - Site Mapping in DynamoDB", help="Sheet name to read")
    parser.add_argument("--sample", action="store_true", help="Insert sample/test data instead of reading Excel")
    parser.add_argument("--dry-run", action="store_true", help="Print what would be written without writing")
    args = parser.parse_args()

    if args.sample:
        seed_sample_data(dry_run=args.dry_run)
        return

    if not args.file:
        print("Error: --file is required (or use --sample for test data)")
        sys.exit(1)

    file_path = Path(args.file)
    if not file_path.exists():
        print(f"Error: File not found: {file_path}")
        sys.exit(1)

    print(f"Reading: {file_path} (sheet: '{args.sheet}')")
    rows = load_excel(str(file_path), sheet_name=args.sheet)
    print(f"Rows loaded: {len(rows)}")

    parent_count, child_count, skipped = seed_from_rows(rows, dry_run=args.dry_run)

    prefix = "[DRY RUN] " if args.dry_run else ""
    print(f"\n{prefix}Done!")
    print(f"  Parents written: {parent_count}")
    print(f"  Children written: {child_count}")
    print(f"  Skipped/duplicates: {skipped}")


if __name__ == "__main__":
    main()
