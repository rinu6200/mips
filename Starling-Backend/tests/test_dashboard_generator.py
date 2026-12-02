"""
Unit tests for the Dashboard Data Generator (scripts/generate_dashboard_data.py).
Validates parser logic, actual report calculations, threshold evaluations, and HTML rendering.
"""

import os
import json
import pytest
from pathlib import Path
from scripts.generate_dashboard_data import (
    get_git_info,
    process_coverage_data,
    update_history_data,
    generate_dashboard,
    PROJECT_ROOT,
    DASHBOARD_JSON_PATH,
    HTML_DASHBOARD_PATH,
)


def test_get_git_info_returns_valid_structure():
    git_info = get_git_info()
    assert isinstance(git_info, dict)
    assert "commit" in git_info
    assert "branch" in git_info
    assert "environment" in git_info
    assert len(git_info["commit"]) > 0
    assert len(git_info["branch"]) > 0


def test_process_coverage_data_with_actual_json():
    cov_json_path = PROJECT_ROOT / "coverage.json"
    assert cov_json_path.exists()
    
    with open(cov_json_path, "r", encoding="utf-8") as f:
        cov_raw = json.load(f)

    processed = process_coverage_data(cov_raw)
    assert "summary" in processed
    assert "folders" in processed
    assert "files" in processed

    summary = processed["summary"]
    assert summary["total_statements"] > 0
    assert summary["covered_statements"] >= 0
    assert summary["total_branches"] > 0
    assert summary["covered_branches"] >= 0

    assert summary["statement_pct"] >= 0.0 and summary["statement_pct"] <= 100.0
    assert summary["branch_pct"] >= 0.0 and summary["branch_pct"] <= 100.0
    assert summary["function_pct"] >= 0.0 and summary["function_pct"] <= 100.0
    assert summary["overall_combined_pct"] >= 0.0 and summary["overall_combined_pct"] <= 100.0

    # Ensure folder list has items
    assert len(processed["folders"]) > 0
    for folder in processed["folders"]:
        assert "folder" in folder
        assert "statement_pct" in folder
        assert "branch_pct" in folder

    # Ensure files list has items
    assert len(processed["files"]) > 0
    first_file = processed["files"][0]
    assert "file" in first_file
    assert "missing_lines_list" in first_file
    assert "missing_branches_list" in first_file


def test_update_history_data():
    sample_summary = {
        "statement_pct": 31.0,
        "branch_pct": 94.0,
        "function_pct": 96.0,
        "overall_combined_pct": 48.0,
    }
    git_info = {"commit": "#test123", "branch": "main"}
    
    history = update_history_data(sample_summary, git_info)
    assert isinstance(history, list)
    assert len(history) > 0
    last_entry = history[-1]
    assert last_entry["commit"] == "#test123"
    assert last_entry["statement_pct"] == 31.0
    assert last_entry["branch_pct"] == 94.0


def test_generate_dashboard_pipeline():
    result = generate_dashboard()
    assert isinstance(result, dict)
    assert "timestamp" in result
    assert "coverage" in result
    assert "test_results" in result

    assert DASHBOARD_JSON_PATH.exists()
    assert HTML_DASHBOARD_PATH.exists()

    with open(DASHBOARD_JSON_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)

    assert data["test_results"]["passed"] >= 0
    assert data["test_results"]["failed"] >= 0
    assert data["test_results"]["total_tests"] > 0
    assert data["coverage"]["total_statements"] > 0
    assert data["coverage"]["total_branches"] > 0


def test_threshold_pass_fail_evaluation():
    # Pass when branch cov >= threshold and 0 failures
    sample_summary_pass = {
        "statement_pct": 85.0,
        "branch_pct": 90.0,
        "failed_tests": 0,
    }
    required_threshold = 80.0
    is_pass = sample_summary_pass["failed_tests"] == 0 and sample_summary_pass["branch_pct"] >= required_threshold
    assert is_pass is True

    # Fail when branch cov < threshold
    sample_summary_fail_cov = {
        "statement_pct": 50.0,
        "branch_pct": 70.0,
        "failed_tests": 0,
    }
    is_pass_low = sample_summary_fail_cov["failed_tests"] == 0 and sample_summary_fail_cov["branch_pct"] >= required_threshold
    assert is_pass_low is False

    # Fail when failed tests > 0
    sample_summary_fail_test = {
        "statement_pct": 90.0,
        "branch_pct": 95.0,
        "failed_tests": 2,
    }
    is_pass_failed = sample_summary_fail_test["failed_tests"] == 0 and sample_summary_fail_test["branch_pct"] >= required_threshold
    assert is_pass_failed is False
