"""INC1570589: the evaluation agreement upload must stay limited to super admins."""
import ast
import pathlib

SOURCE = (pathlib.Path(__file__).resolve().parents[2] / "routes" / "admin.py").read_text(encoding="utf-8")


def test_agreement_upload_checks_for_super_admin_before_reading_the_file():
    upload = next(n for n in ast.walk(ast.parse(SOURCE))
                  if isinstance(n, ast.AsyncFunctionDef) and n.name == "save_evaluation_agreement_upload")
    body = ast.unparse(upload)
    assert "await get_admin_context(req_raw, idToken)" in body
    assert "super_admin" in body
    assert body.index("get_admin_context") < body.index("file.read()")


def test_no_commented_out_permission_checks():
    assert "DEV BYPASS" not in SOURCE
