import pytest
from configurator.keys import (
    now_iso,
    make_project_pk,
    make_project_sk,
    make_config_pk,
    make_config_sk,
    make_org_config_gsi_pk,
    make_org_config_gsi_sk,
    make_config_by_id_gsi_pk,
)

def test_keys_formatting():
    ts = now_iso()
    assert ts.endswith("Z")
    assert "T" in ts

    assert make_project_pk("org123") == "ORG#org123"
    assert make_project_sk("proj456") == "PROJECT#proj456"
    assert make_config_pk("proj456") == "PROJECT#proj456"
    assert make_config_sk("cfg789") == "CONFIG#cfg789"
    assert make_org_config_gsi_pk("org123") == "ORG#org123"
    assert make_org_config_gsi_sk("2026-09-25T12:00:00.000Z", "cfg789") == "CONFIG#2026-09-25T12:00:00.000Z#cfg789"
    assert make_config_by_id_gsi_pk("cfg789") == "CONFIG#cfg789"
