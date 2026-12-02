import subprocess
import sys
from pathlib import Path

def run_tests_with_coverage():
    """Run pytest with coverage collection.

    This function invokes ``coverage run -m pytest`` which discovers and
    executes all tests in the repository while gathering coverage data.
    """
    subprocess.run([sys.executable, "-m", "coverage", "run", "-m", "pytest"], check=True)


def generate_report():
    """Generate a coverage report and format it as a concise table.

    The standard ``coverage report`` output is parsed and reformatted to match
    the requested layout:

    ``File/Module    Statements   Branches   Functions``
    """
    result = subprocess.run(
        [sys.executable, "-m", "coverage", "report", "-m"],
        capture_output=True,
        text=True,
        check=True,
    )
    lines = result.stdout.splitlines()
    # The first line is the header, the last line is the TOTAL summary.
    # Example line format:
    #   module.py            95      5   90%   85%   88%
    # We'll extract filename and the three percentage columns.
    data_rows = []
    total_line = None
    for line in lines:
        if line.strip().startswith("TOTAL"):
            total_line = line
            continue
        if line.strip() and not line.startswith("Name"):
            parts = line.split()
            # Expected parts: [name, stmts, missed, stmts% , branch% , maybe other]
            if len(parts) >= 5:
                name = parts[0]
                stmt_pct = parts[-3] if "%" in parts[-3] else "-"
                branch_pct = parts[-2] if "%" in parts[-2] else "-"
                # Coverage.py does not provide function coverage; placeholder '-'.
                func_pct = "-"
                data_rows.append((name, stmt_pct, branch_pct, func_pct))
    # Print formatted table
    print("File/Module                    Statements   Branches   Functions")
    print("-----------------------------------------------------------------")
    for name, stmt, branch, func in data_rows:
        print(f"{name:<30} {stmt:<12} {branch:<9} {func}")
    print("-----------------------------------------------------------------")
    if total_line:
        # Extract total percentages similar to above.
        parts = total_line.split()
        total_stmt = parts[-3] if "%" in parts[-3] else "-"
        total_branch = parts[-2] if "%" in parts[-2] else "-"
        total_func = "-"
        print(f"TOTAL{'':<29} {total_stmt:<12} {total_branch:<9} {total_func}")


def main():
    run_tests_with_coverage()
    generate_report()

if __name__ == "__main__":
    main()
