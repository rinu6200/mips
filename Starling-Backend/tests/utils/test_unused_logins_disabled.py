"""INC1570589: the unreviewed Google and GitHub logins must not be served."""
import pathlib

SOURCE = (pathlib.Path(__file__).resolve().parents[2] / "application.py").read_text(encoding="utf-8")


def test_google_and_github_logins_are_not_registered():
    assert "google_auth.router" not in SOURCE
    assert "github_auth.router" not in SOURCE


def test_feature_flags_still_registered():
    assert "from routes import feature_flags" in SOURCE
    assert "feature_flags.router" in SOURCE
