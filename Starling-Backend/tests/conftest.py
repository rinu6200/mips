import os
import sys
from unittest.mock import MagicMock

from pathlib import Path
from dotenv import load_dotenv

# Load environment variables for test execution:
# 1. Prefer .env.local if present (local dev)
# 2. Fall back to .env.example if present (CI/CD environments)
_BASE_DIR = Path(__file__).resolve().parent.parent
_env_local_path = _BASE_DIR / ".env.local"
_env_example_path = _BASE_DIR / ".env.example"

if _env_local_path.exists():
    load_dotenv(_env_local_path)
elif _env_example_path.exists():
    load_dotenv(_env_example_path)

# Ensure essential default dummy values exist for CI environments where no env files exist
_DEFAULT_TEST_ENV = {
    "AWS_REGION": "us-west-2",
    "AWS_DEFAULT_REGION": "us-west-2",
    "AWS_ACCESS_KEY_ID": "testing",
    "AWS_SECRET_ACCESS_KEY": "testing",
    "DYNAMODB_PRODUCT_DOWNLOADS_TABLE": "starling-product-downloads",
    "DYNAMODB_COMPONENT_FILES_TABLE": "starling-component-files",
    "DYNAMODB_STARLING_PARTNER_GROUPS": "starling-partner-groups",
    "DYNAMODB_STARLING_JSM_AGENTS_TABLE": "starling-jsm-agents",
    "DYNAMODB_TICKET_ACTIVITY_TABLE": "starling-ticket-activity",
    "DYNAMODB_CSV_EXPORT_JOBS_TABLE": "starling-csv-export-jobs",
    "DYNAMODB_STARLING_ARTIFACTORY_PERMISSION_HISTORY": "starling-artifactory-permission-history",
    "STARLING_ARTIFACTORY_TOKENS_TABLE": "starling-artifactory-tokens",
    "ARTIFACTORY_URL": "http://127.0.0.1:1",
    "ARTIFACTORY_USERNAME": "test",
    "ARTIFACTORY_PASSWORD": "test",
    "ARTIFACTORY_REPO": "test-repo",
    "JIRA_BASE_URL": "https://test.atlassian.net",
    "JIRA_API_TOKEN": "test-jira-token",
    "JIRA_EMAIL": "test-user@mips.com",
    "FNO_BASE_URL": "https://fno.example.com",
    "FNO_TOKEN": "test-fno-token",
    "SES_VERIFIED_EMAIL": "noreply@mips.com",
    "MAX_EMAIL_SIZE_BYTES": "10485760",
    "DOWNLOAD_HUB_PART_ID_SECRET_KEY": "test-download-hub-secret-key",
    "SESSION_SECRET_KEY": "test-session-secret-key-32-chars-long",
    "STARLING_API_BASE_URL": "https://backend.mips.com",
    "DD_TRACE_ENABLED": "false",
    "JIRA_ORGANIZATIONS_CUSTOM_FIELD": "customfield_10002",
    "JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD": "customfield_10288",
    "JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD": "customfield_10387",
    "JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD": "customfield_10321",
    "JIRA_EVAL_PRODUCT_CUSTOM_FIELD": "customfield_10354",
    "JIRA_EVAL_DURATION_CUSTOM_FIELD": "customfield_10355",
    "JIRA_EVAL_LICENSE_TYPE_CUSTOM_FIELD": "customfield_10356",
    "JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD": "customfield_10137",
    "JIRA_REQUEST_TYPE_CUSTOM_FIELD": "customfield_10010",
    "JIRA_INTERNAL_CC_CUSTOM_FIELD": "customfield_10181",
    "JIRA_CASE_NUMBER_CUSTOM_FIELD": "customfield_10651",
    "JIRA_CASE_CLOSED_DATE_CUSTOM_FIELD": "customfield_10652",
    "JIRA_SITEID_CUSTOM_FIELD": "customfield_10552",
    "JIRA_EMAIL_LIST_CUSTOM_FIELD": "customfield_10553",
    "JIRA_TRACKING_NUMBER_CUSTOM_FIELD": "customfield_10222",
    "JIRA_CUSTOMER_LOGO_FIELD_ID": "customfield_10722",
    "JIRA_SUPPORT_CASE_FIELD_ID": "customfield_10721",
    "JIRA_OCCURRED_AT_FIELD_ID": "customfield_10761",
    "JIRA_LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD": "customfield_10763",
    "DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE": "starling-jira-product-hierarchy",
    "JIRA_SERVICE_DESK_ID": "10",
    "JIRA_SUPPORT_REQUEST_TYPE_ID": "101",
}

for _k, _v in _DEFAULT_TEST_ENV.items():
    if os.environ.get(_k) in (None, "string", ""):
        os.environ[_k] = _v

# Disable Datadog APM tracer if ddtrace module is loaded
try:
    import ddtrace
    ddtrace.tracer.enabled = False
except Exception:
    pass

try:
    from config.settings import settings
    if not getattr(settings, "DOWNLOAD_HUB_PART_ID_SECRET_KEY", None):
        settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY = os.getenv("DOWNLOAD_HUB_PART_ID_SECRET_KEY", "test-download-hub-secret-key")
    if not getattr(settings, "SESSION_SECRET_KEY", None):
        settings.SESSION_SECRET_KEY = os.getenv("SESSION_SECRET_KEY", "test-session-secret-key-32-chars-long")
    for _jk, _jv in _DEFAULT_TEST_ENV.items():
        if _jk.startswith("JIRA_") and not getattr(settings, _jk, None):
            setattr(settings, _jk, os.getenv(_jk, _jv))

    import config.constants as _c
    if not getattr(_c, "PRODUCT_L1_CUSTOM_FIELD", None):
        _c.PRODUCT_L1_CUSTOM_FIELD = settings.JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD
    if not getattr(_c, "INTERNAL_PRIORITY_CUSTOM_FIELD", None):
        _c.INTERNAL_PRIORITY_CUSTOM_FIELD = settings.JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD
    if not getattr(_c, "INTERNAL_CC_CUSTOM_FIELD", None):
        _c.INTERNAL_CC_CUSTOM_FIELD = settings.JIRA_INTERNAL_CC_CUSTOM_FIELD
    if not getattr(_c, "ORGANIZATIONS_CUSTOM_FIELD", None):
        _c.ORGANIZATIONS_CUSTOM_FIELD = settings.JIRA_ORGANIZATIONS_CUSTOM_FIELD
    if not getattr(_c, "REQUEST_TYPE_CUSTOM_FIELD", None):
        _c.REQUEST_TYPE_CUSTOM_FIELD = settings.JIRA_REQUEST_TYPE_CUSTOM_FIELD
    if not getattr(_c, "CASE_NUMBER_CUSTOM_FIELD", None):
        _c.CASE_NUMBER_CUSTOM_FIELD = settings.JIRA_CASE_NUMBER_CUSTOM_FIELD
    if not getattr(_c, "SITEID_CUSTOM_FIELD", None):
        _c.SITEID_CUSTOM_FIELD = settings.JIRA_SITEID_CUSTOM_FIELD
    if not getattr(_c, "SUPPORT_REQUEST_TYPE_CUSTOM_FIELD", None):
        _c.SUPPORT_REQUEST_TYPE_CUSTOM_FIELD = settings.JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD
    if not getattr(_c, "EVAL_PRODUCT_CUSTOM_FIELD", None):
        _c.EVAL_PRODUCT_CUSTOM_FIELD = settings.JIRA_EVAL_PRODUCT_CUSTOM_FIELD
except Exception:
    pass


# Safely patch boto3.resource and boto3.client for region & table name fallbacks during testing
import boto3
_orig_boto3_resource = boto3.resource
_orig_boto3_client = boto3.client

def _safe_boto3_resource(service_name, *args, **kwargs):
    if not kwargs.get("region_name"):
        kwargs["region_name"] = os.getenv("AWS_REGION") or "us-east-1"
    res = _orig_boto3_resource(service_name, *args, **kwargs)
    if service_name == "dynamodb":
        orig_table = res.Table
        def _safe_table(name, *targs, **tkwargs):
            if not name:
                name = "dummy_table"
            return orig_table(name, *targs, **tkwargs)
        res.Table = _safe_table
    return res

def _safe_boto3_client(service_name, *args, **kwargs):
    if service_name == "secretsmanager":
        mock_sm = MagicMock()
        mock_sm.get_secret_value.return_value = {"SecretString": "{}"}
        return mock_sm
    if not kwargs.get("region_name"):
        kwargs["region_name"] = os.getenv("AWS_REGION") or "us-east-1"
    return _orig_boto3_client(service_name, *args, **kwargs)

boto3.resource = _safe_boto3_resource
boto3.client = _safe_boto3_client

import io
import ast
import datetime
import pytest
import asyncio
from unittest.mock import MagicMock, AsyncMock
from fastapi.testclient import TestClient
from application import app


# ---------------------------------------------------------------------------
# Shared fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def mock_session_data():
    return {
        "email": "test-user@mips.com",
        "name": "Test User",
        "groups": ["b49bcd1a-af37-4ffa-8e4e-2977e17b15a4"],
    }


@pytest.fixture
def mock_jira_client():
    client = MagicMock()
    client.search_tickets = AsyncMock()
    client.get_requests = AsyncMock()
    client.get_ticket_by_key = AsyncMock()
    client.create_customer_request = AsyncMock()
    client.api_email = "service-account@jira.com"
    return client


@pytest.fixture
def test_client():
    return TestClient(app)


@pytest.fixture
def mock_jira_response():
    return {
        "tickets": [
            {
                "issueKey": "PROJ-1",
                "summary": "Test Ticket 1",
                "status": "Open",
                "priority": "High",
                "assignee": {"displayName": "Dev User"},
                "projectName": "Test Project",
                "createdDate": "2023-10-27T10:00:00.000+0000",
            }
        ],
        "total": 1,
    }


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.get_event_loop_policy().new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(autouse=True)
def _isolate_whats_new_feed(monkeypatch):
    """Ticket-activity tests must never write to a real "What's New" table."""
    monkeypatch.setattr(
        "services.activity_logger.publish_ticket_activity_notifications",
        AsyncMock(return_value=0),
    )


# Monkeypatch coverage.misc.file_be_gone and coverage.data.file_be_gone to prevent WinError 32 on Windows with xdist
try:
    import coverage.misc
    import coverage.data
    import errno

    def _safe_file_be_gone(path: str) -> None:
        try:
            os.remove(path)
        except OSError as e:
            if getattr(e, "winerror", None) == 32 or e.errno in (errno.EACCES, errno.EPERM, errno.ENOENT):
                pass
            else:
                raise

    coverage.misc.file_be_gone = _safe_file_be_gone
    coverage.data.file_be_gone = _safe_file_be_gone
except Exception:
    pass


def pytest_configure(config):
    """Enable branch coverage in cov_controller if pytest-cov is running."""
    import time
    config._execution_start_time = time.time()
    cov_plugin = config.pluginmanager.get_plugin("_cov")
    if cov_plugin and hasattr(cov_plugin, "cov_controller") and cov_plugin.cov_controller:
        try:
            cov_plugin.cov_controller.cov.config.branch = True
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Unified UNIT TEST COVERAGE REPORT
# ---------------------------------------------------------------------------

def _get_actual_build_number():
    for var in ["GITHUB_RUN_NUMBER", "CI_BUILD_NUMBER", "BUILD_NUMBER", "GITHUB_SHA"]:
        val = os.getenv(var)
        if val:
            return f"#{val[:7]}" if len(val) == 40 else f"#{val}"
    try:
        import subprocess
        sha = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], stderr=subprocess.DEVNULL, cwd=os.getcwd()).decode().strip()
        if sha:
            return f"#{sha}"
    except Exception:
        pass
    return "Local-Dev"


def _get_actual_environment():
    if os.getenv("GITHUB_ACTIONS"):
        return "GitHub Actions CI"
    elif os.getenv("CI"):
        return "CI Pipeline"
    return "Local Development"


@pytest.hookimpl(trylast=True)
def pytest_terminal_summary(terminalreporter, exitstatus, config):
    """Print module coverage breakdown and unified UNIT TEST COVERAGE REPORT."""
    if hasattr(config, "workerinput"):
        return

    import coverage as cov_module
    import time

    stats   = terminalreporter.stats
    passed  = len(stats.get("passed",  []))
    failed  = len(stats.get("failed",  []))
    skipped = len(stats.get("skipped", []))
    total   = passed + failed + skipped + len(stats.get("error", []))

    start_time = getattr(config, "_execution_start_time", None) or getattr(terminalreporter, "_sessionstarttime", None)
    duration_secs = (time.time() - start_time) if start_time else (getattr(terminalreporter, "duration", 0) or 0)
    minutes, seconds = divmod(int(duration_secs), 60)
    duration_str = "{0}m {1}s".format(minutes, seconds)

    stmt_pct   = 0
    branch_pct = 0
    func_pct   = 0
    line_pct   = 0
    overall_cov = 0
    required_str = "N/A"
    module_rows = []

    try:
        cov_plugin = config.pluginmanager.get_plugin("_cov")
        cov = None
        if cov_plugin and hasattr(cov_plugin, "cov_controller") and cov_plugin.cov_controller:
            cov = cov_plugin.cov_controller.cov

        if cov is None:
            cov = cov_module.Coverage()
            cov.load()

        buf = io.StringIO()
        cov.report(file=buf, show_missing=False, skip_covered=False)
        report_lines = buf.getvalue().splitlines()

        cov_data = cov.get_data()
        lines_map = {}
        if cov_data:
            for f in cov_data.measured_files():
                lines_map[os.path.abspath(f).lower()] = set(cov_data.lines(f) or [])

        tot_stmt_exec, tot_stmt_all = 0, 0
        tot_br_exec, tot_br_all     = 0, 0
        tot_fn_exec, tot_fn_all     = 0, 0

        from collections import defaultdict
        folder_stats = defaultdict(lambda: {"s_exec": 0, "s_all": 0, "b_exec": 0, "b_all": 0, "f_exec": 0, "f_all": 0})
        seen_files = set()

        for line in report_lines:
            line = line.strip()
            if not line or line.startswith("Name") or line.startswith("-") or line.startswith("TOTAL"):
                continue

            parts = line.split()
            if len(parts) >= 4:
                file_path = parts[0]
                norm_path = file_path.replace("\\", "/").lower()
                if any(p in norm_path for p in ["tests/", "venv/", "site-packages/", "scratch/", "sitecustomize", "generate_dashboard_data"]):
                    continue

                abs_path = os.path.abspath(file_path)
                if not os.path.exists(abs_path):
                    continue

                abs_lower = abs_path.lower()
                if abs_lower in seen_files:
                    continue
                seen_files.add(abs_lower)

                try:
                    stmts = int(parts[1])
                    miss  = int(parts[2])
                    exec_s = stmts - miss

                    exec_b, total_b = 0, 0
                    if len(parts) >= 6 and parts[3].isdigit() and parts[4].isdigit():
                        total_b = int(parts[3])
                        partial_b = int(parts[4])
                        exec_b = total_b - partial_b

                    lines_set = lines_map.get(abs_lower, set())

                    f_total, f_exec = 0, 0
                    try:
                        with open(abs_path, "r", encoding="utf-8") as f:
                            tree = ast.parse(f.read(), filename=abs_path)
                        for node in ast.walk(tree):
                            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                                f_total += 1
                                if node.lineno in lines_set or (node.body and node.body[0].lineno in lines_set):
                                    f_exec += 1
                    except Exception:
                        pass

                    tot_stmt_exec += exec_s
                    tot_stmt_all  += stmts
                    tot_br_exec   += exec_b
                    tot_br_all    += total_b
                    tot_fn_exec   += f_exec
                    tot_fn_all    += f_total

                    rel_path = os.path.relpath(abs_path, os.getcwd()).replace("\\", "/")
                    rel_parts = rel_path.split("/")
                    folder_key = (rel_parts[0] + "/") if len(rel_parts) > 1 else "root"

                    folder_stats[folder_key]["s_exec"] += exec_s
                    folder_stats[folder_key]["s_all"]  += stmts
                    folder_stats[folder_key]["b_exec"] += exec_b
                    folder_stats[folder_key]["b_all"]  += total_b
                    folder_stats[folder_key]["f_exec"] += f_exec
                    folder_stats[folder_key]["f_all"]  += f_total

                except ValueError:
                    continue

        stmt_pct   = int(round(tot_stmt_exec / tot_stmt_all * 100)) if tot_stmt_all > 0 else 0
        branch_pct = int(round(tot_br_exec / tot_br_all * 100)) if tot_br_all > 0 else stmt_pct
        func_pct   = int(round(tot_fn_exec / tot_fn_all * 100)) if tot_fn_all > 0 else stmt_pct
        line_pct   = stmt_pct

        total_combined_all  = tot_stmt_all + tot_br_all
        total_combined_exec = tot_stmt_exec + tot_br_exec
        overall_cov = int(round(total_combined_exec / total_combined_all * 100)) if total_combined_all > 0 else stmt_pct

        module_rows = []
        for fkey in sorted(folder_stats.keys()):
            st = folder_stats[fkey]
            s_pct = int(round(st["s_exec"] / st["s_all"] * 100)) if st["s_all"] > 0 else 100
            b_pct = int(round(st["b_exec"] / st["b_all"] * 100)) if st["b_all"] > 0 else s_pct
            f_pct = int(round(st["f_exec"] / st["f_all"] * 100)) if st["f_all"] > 0 else s_pct
            module_rows.append((fkey, s_pct, b_pct, f_pct))

        configured = cov.get_option("fail_under")
        if configured:
            required_str = f"{int(configured)}%"

    except Exception:
        pass

    status = "PASS" if failed == 0 else "FAIL"

    test_suite   = "Backend Unit Tests"
    build_number = _get_actual_build_number()
    environment  = _get_actual_environment()
    exec_date    = datetime.datetime.now().strftime("%d-%b-%Y")

    report = [
        "========================================================",
        "             UNIT TEST COVERAGE REPORT",
        "========================================================",
        "",
        "Test Suite       : " + test_suite,
        "Build            : " + build_number,
        "Environment      : " + environment,
        "Date             : " + exec_date,
        "",
        "--------------------------------------------------------",
        "TEST RESULTS",
        "--------------------------------------------------------",
        "Total Tests      : " + str(total),
        "Passed           : " + str(passed),
        "Failed           : " + f"{failed:>4}",
        "Skipped          : " + f"{skipped:>4}",
        "Duration         : " + duration_str,
        "",
        "--------------------------------------------------------",
        "COVERAGE",
        "--------------------------------------------------------",
        "Statements       : " + str(stmt_pct) + "%",
        "Branches         : " + str(branch_pct) + "%",
        "Functions        : " + str(func_pct) + "%",
        "",
        "Overall Coverage : " + str(overall_cov) + "%",
        "Required         : " + required_str,
        "Status           : " + status,
        "--------------------------------------------------------",
    ]

    if module_rows:
        report.append(f"{'Folder/Directory':<31} {'Statements':<12} {'Branches':<11} {'Functions':<10}")
        report.append("-" * 65)
        for r in module_rows:
            report.append(f"{r[0]:<31} {str(r[1])+'%':<12} {str(r[2])+'%':<11} {str(r[3])+'%':<10}")
        report.append("-" * 65)
        report.append(f"{'TOTAL':<31} {str(stmt_pct)+'%':<12} {str(branch_pct)+'%':<11} {str(func_pct)+'%':<10}")
        report.append("")

    terminalreporter.ensure_newline()
    for line in report:
        terminalreporter.write_line(line)

    github_summary = os.getenv("GITHUB_STEP_SUMMARY")
    if github_summary:
        try:
            with open(github_summary, "a", encoding="utf-8") as fh:
                fh.write("### 📊 UNIT TEST COVERAGE REPORT\n\n```text\n" + "\n".join(report) + "\n```\n")
        except Exception:
            pass

    # Clean up temporary process coverage artifacts after generating the report
    try:
        root_dir = os.getcwd()
        for item in os.listdir(root_dir):
            if item.startswith(".coverage.") and item != ".coverage":
                fpath = os.path.join(root_dir, item)
                if os.path.isfile(fpath):
                    try:
                        os.remove(fpath)
                    except Exception:
                        pass
    except Exception:
        pass

