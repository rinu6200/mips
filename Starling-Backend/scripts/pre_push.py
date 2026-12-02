#!/usr/bin/env python3
"""
Pre-push hook script to run unit tests before git push.

This script is invoked by pre-commit's pre-push hook. It runs all unit tests
using pytest and exits with an appropriate status code.

Usage:
    - Run automatically by pre-commit before git push
    - Can be skipped by setting SKIP_PRE_PUSH_TESTS=true in environment
"""

import os
import sys
import subprocess
import xml.etree.ElementTree as ET

# Ensure venv site-packages is in sys.path if running under global python
repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
venv_site = os.path.join(repo_root, "venv", "Lib", "site-packages") if sys.platform == "win32" else os.path.join(repo_root, "venv", "lib", f"python{sys.version_info.major}.{sys.version_info.minor}", "site-packages")
if os.path.exists(venv_site) and venv_site not in sys.path:
    sys.path.insert(0, venv_site)

try:
    from dotenv import load_dotenv
except ImportError:
    def load_dotenv(*args, **kwargs):
        pass


def _cleanup_artifacts():
    """Clear temporary coverage process files and scratch artifacts after execution."""
    try:
        for item in os.listdir(repo_root):
            if item.startswith(".coverage.") and item != ".coverage":
                fpath = os.path.join(repo_root, item)
                if os.path.isfile(fpath):
                    try:
                        os.remove(fpath)
                    except Exception:
                        pass
    except Exception:
        pass


def _get_test_summary(report_xml_path):
    """Extract test summary stats and details from pytest JUnit XML report."""
    if not os.path.exists(report_xml_path):
        return None

    try:
        tree = ET.parse(report_xml_path)
        root = tree.getroot()

        total = 0
        passed = 0
        failed = 0
        skipped = 0
        failed_tests = []

        testsuites = root.findall("testsuite") if root.tag == "testsuites" else [root]
        for suite in testsuites:
            for testcase in suite.findall("testcase"):
                total += 1
                name = testcase.get("name", "")
                classname = testcase.get("classname", "")

                failure = testcase.find("failure")
                error = testcase.find("error")
                skip = testcase.find("skipped")

                if failure is not None or error is not None:
                    failed += 1
                    err_node = failure if failure is not None else error
                    msg = err_node.get("message", "Test failed")
                    failed_tests.append({"name": name, "classname": classname, "message": msg})
                elif skip is not None:
                    skipped += 1
                else:
                    passed += 1

        return {
            "total": total,
            "passed": passed,
            "failed": failed,
            "skipped": skipped,
            "failed_tests": failed_tests,
        }
    except Exception:
        return None


def main():
    """Main entry point for pre-push test runner."""
    # Load environment variables from .env.local file
    load_dotenv(os.path.join(repo_root, ".env.local"))
    
    # Check if tests should be skipped
    skip_tests = os.getenv("SKIP_PRE_PUSH_TESTS", "false").lower() in ("true", "1", "yes")
    
    if skip_tests:
        print("Skipping unit tests (SKIP_PRE_PUSH_TESTS is set)")
        return 0
    
    print("Running unit tests before push...")
    
    # Prefer venv python executable if available
    venv_python = os.path.join(repo_root, "venv", "Scripts", "python.exe") if sys.platform == "win32" else os.path.join(repo_root, "venv", "bin", "python")
    python_exe = venv_python if os.path.exists(venv_python) else sys.executable

    report_xml = os.path.join(repo_root, "report.xml")

    # Run pytest relying on pytest.ini configuration
    result = subprocess.run(
        [python_exe, "-m", "pytest"],
        cwd=repo_root,
    )
    
    summary = _get_test_summary(report_xml)
    _cleanup_artifacts()

    if result.returncode == 0:
        if summary:
            print(f"All unit tests passed ({summary['passed']}/{summary['total']} passed).")
        else:
            print("All unit tests passed")
        return 0
    else:
        if summary:
            print(f"\nUnit tests failed: {summary['failed']} failed, {summary['passed']} passed, {summary['skipped']} skipped out of {summary['total']} tests.")
            if summary["failed_tests"]:
                print("\nFailed Test Cases:")
                for ft in summary["failed_tests"]:
                    print(f"  - {ft['classname']} :: {ft['name']}")
                    if ft['message']:
                        print(f"    Message: {ft['message']}")
            print("\nPush aborted.")
        else:
            print(f"\nUnit tests failed (exit code {result.returncode}). Push aborted.")
        return result.returncode


if __name__ == "__main__":
    sys.exit(main())
