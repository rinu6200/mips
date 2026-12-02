"""
Unit tests for services/eval_license_automation.py
"""
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from services.eval_license_automation import (
    _ticket_key_to_site_id,
    _extract_product_code,
    _extract_real_site_id_groups,
    _build_adf_paragraph,
    _get_entra_group_by_display_name,
    _find_entra_group_by_site_id,
    _get_or_create_entra_group,
    _write_site_id_to_ticket,
    set_artifactory_permissions,
    _scenario_1_new_user,
    _scenario_2_existing_user,
    _scenario_3_existing_siteid_user,
    run,
)


def test_ticket_key_to_site_id_standard():
    assert _ticket_key_to_site_id("UN-3133") == "UN_3133"
    assert _ticket_key_to_site_id("un-100") == "UN_100"


def test_ticket_key_to_site_id_gf_eval():
    assert _ticket_key_to_site_id("UN-3133", is_gf_eval=True) == "GF_EVAL_UN_3133"
    assert _ticket_key_to_site_id("GF_EVAL_UN_3133", is_gf_eval=True) == "GF_EVAL_UN_3133"


def test_extract_product_code():
    assert _extract_product_code("ASIP Programmer (NXP) (C166-0)") == "C166-0"
    assert _extract_product_code("Tool (CODE1)") == "CODE1"
    assert _extract_product_code("No Parentheses") is None


def test_extract_real_site_id_groups():
    groups = [
        "partner-100-pyrenees-SITE1",
        "random-entra-group",
        "partner-acme-pyrenees-SITE2",
    ]
    extracted = _extract_real_site_id_groups(groups)
    assert len(extracted) == 2
    assert ("partner-100-pyrenees-SITE1", "SITE1") in extracted
    assert ("partner-acme-pyrenees-SITE2", "SITE2") in extracted


def test_build_adf_paragraph():
    adf = _build_adf_paragraph("Test text message")
    assert adf["type"] == "doc"
    assert adf["content"][0]["type"] == "paragraph"
    assert adf["content"][0]["content"][0]["text"] == "Test text message"


@pytest.mark.asyncio
async def test_run_missing_user_in_graph():
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"formData": {}})

    with patch("services.eval_license_automation.external_graph_client") as mock_graph:
        mock_graph.search_user = AsyncMock(return_value=None)
        mock_graph.invite_user = AsyncMock(return_value=None)

        with pytest.raises(ValueError, match="User not found in external Entra ID"):
            await run("UN-999", "ghost@mips.com", mock_jira)


@pytest.mark.asyncio
async def test_set_artifactory_permissions_no_product_code():
    res = await set_artifactory_permissions("test-group", ["NoCode"])
    assert res["status"] == "error"
    assert "Could not extract product code" in res["error"]


@pytest.mark.asyncio
async def test_set_artifactory_permissions_no_products_found():
    with patch("services.eval_license_automation.get_product_downloads_repo") as mock_repo:
        mock_repo.return_value.get_downloads_by_product_ids.return_value = []
        res = await set_artifactory_permissions("test-group", ["Product (PRD-1)"])
        assert res["status"] == "error"
        assert "No products found" in res["error"]


@pytest.mark.asyncio
async def test_set_artifactory_permissions_no_components():
    with patch("services.eval_license_automation.get_product_downloads_repo") as mock_repo:
        mock_repo.return_value.get_downloads_by_product_ids.return_value = [{"components": []}]
        res = await set_artifactory_permissions("test-group", ["Product (PRD-1)"])
        assert res["status"] == "error"
        assert "No components found" in res["error"]


@pytest.mark.asyncio
async def test_set_artifactory_permissions_put_error():
    with patch("services.eval_license_automation.get_product_downloads_repo") as mock_p_repo, \
         patch("services.eval_license_automation.get_component_files_repo") as mock_c_repo, \
         patch("services.eval_license_automation.settings") as mock_settings, \
         patch("httpx.AsyncClient.put", new_callable=AsyncMock) as mock_put:
        mock_p_repo.return_value.get_downloads_by_product_ids.return_value = [{"components": ["c1"]}]
        mock_c_repo.return_value.get_components_by_ids.return_value = [
            {"file_metadata": {"folders": {"v1": [{"path": "short/path"}]}}}
        ]
        mock_settings.JFROG_BASE_URL = "https://jfrog.example.com"
        mock_settings.JFROG_TOKEN = "token"
        mock_settings.ARTIFACTORY_PERMISSION_REPO_NAME = "repo1"

        mock_resp = MagicMock()
        mock_resp.status_code = 500
        mock_resp.text = "Internal Server Error"
        mock_put.return_value = mock_resp

        res = await set_artifactory_permissions("test-group", ["Product (PRD-1)"])
        assert res["status"] == "error"
        assert "HTTP 500" in res["error"]


@pytest.mark.asyncio
async def test_set_artifactory_permissions_missing_jfrog_settings():
    with patch("services.eval_license_automation.get_product_downloads_repo") as mock_p_repo, \
         patch("services.eval_license_automation.get_component_files_repo") as mock_c_repo, \
         patch("services.eval_license_automation.settings") as mock_settings:
        mock_p_repo.return_value.get_downloads_by_product_ids.return_value = [{"components": ["c1"]}]
        mock_c_repo.return_value.get_components_by_ids.return_value = []
        mock_settings.JFROG_BASE_URL = ""
        mock_settings.JFROG_TOKEN = ""
        res = await set_artifactory_permissions("test-group", ["Product (PRD-1)"])
        assert res["status"] == "error"
        assert "JFROG_BASE_URL or JFROG_TOKEN not configured" in res["error"]


@pytest.mark.asyncio
async def test_set_artifactory_permissions_success():
    with patch("services.eval_license_automation.get_product_downloads_repo") as mock_p_repo, \
         patch("services.eval_license_automation.get_component_files_repo") as mock_c_repo, \
         patch("services.eval_license_automation.settings") as mock_settings, \
         patch("httpx.AsyncClient.put", new_callable=AsyncMock) as mock_put:
        mock_p_repo.return_value.get_downloads_by_product_ids.return_value = [{"components": ["c1"]}]
        mock_c_repo.return_value.get_components_by_ids.return_value = [
            {
                "file_metadata": {
                    "folders": {
                        "v1": [
                            {"path": "/ARC/tools/sub/file.tar"},
                            {"path": "/OTHER/tools/sub/deep/file.tar"},
                        ]
                    }
                }
            }
        ]
        mock_settings.JFROG_BASE_URL = "https://jfrog.example.com"
        mock_settings.JFROG_TOKEN = "fake_token"
        mock_settings.ARTIFACTORY_PERMISSION_REPO_NAME = "repo1,repo2"

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.text = "OK"
        mock_put.return_value = mock_resp

        res = await set_artifactory_permissions("test-group", ["Product (PRD-1)"])
        assert res["status"] == "ok"
        assert res["permission_target"] == "test-group-Access"
        assert "LMD/**" in res["patterns"]


@pytest.mark.asyncio
async def test_get_entra_group_by_display_name_found():
    with patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get:
        mock_graph.get_app_token = AsyncMock(return_value="token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {"value": [{"id": "grp-123", "displayName": "test-grp"}]}
        mock_get.return_value = mock_resp

        group = await _get_entra_group_by_display_name("test-grp")
        assert group is not None
        assert group["id"] == "grp-123"


@pytest.mark.asyncio
async def test_get_entra_group_by_display_name_not_found():
    with patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get:
        mock_graph.get_app_token = AsyncMock(return_value="token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {"value": []}
        mock_get.return_value = mock_resp

        group = await _get_entra_group_by_display_name("non-existent")
        assert group is None


@pytest.mark.asyncio
async def test_get_entra_group_by_display_name_error():
    with patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get:
        mock_graph.get_app_token = AsyncMock(return_value="token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 500
        mock_get.return_value = mock_resp

        group = await _get_entra_group_by_display_name("error-case")
        assert group is None


@pytest.mark.asyncio
async def test_find_entra_group_by_site_id():
    with patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get:
        mock_graph.get_app_token = AsyncMock(return_value="token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {"value": [{"id": "g-site", "displayName": "partner-1-pyrenees-SITE"}]}
        mock_get.return_value = mock_resp

        found = await _find_entra_group_by_site_id("SITE")
        assert found is not None
        assert found["id"] == "g-site"


@pytest.mark.asyncio
async def test_get_or_create_entra_group_already_exists():
    with patch("services.eval_license_automation._get_entra_group_by_display_name", new_callable=AsyncMock) as mock_get:
        mock_get.return_value = {"id": "existing-grp-id", "displayName": "my-grp"}
        res = await _get_or_create_entra_group("my-grp", "LOGO", "SITE", "UN-1")
        assert res["status"] == "already_exists"
        assert res["group_id"] == "existing-grp-id"


@pytest.mark.asyncio
async def test_get_or_create_entra_group_created():
    with patch("services.eval_license_automation._get_entra_group_by_display_name", new_callable=AsyncMock) as mock_get, \
         patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("services.eval_license_automation.get_partner_groups_repo") as mock_p_repo, \
         patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
        mock_get.return_value = None
        mock_graph.get_app_token = AsyncMock(return_value="token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 201
        mock_resp.json.return_value = {"id": "new-grp-id", "displayName": "new-grp"}
        mock_post.return_value = mock_resp

        mock_p_repo.return_value.upsert_group = MagicMock()

        res = await _get_or_create_entra_group("new-grp", "LOGO", "SITE", "UN-1")
        assert res["status"] == "created"
        assert res["group_id"] == "new-grp-id"
        mock_p_repo.return_value.upsert_group.assert_called_once()


@pytest.mark.asyncio
async def test_write_site_id_to_ticket():
    mock_jira = MagicMock()
    mock_jira.update_issue = AsyncMock(return_value={"success": True})
    with patch("services.eval_license_automation.settings") as mock_settings:
        mock_settings.JIRA_SITEID_CUSTOM_FIELD = "customfield_1001"
        res = await _write_site_id_to_ticket("UN-10", "SITE10", mock_jira)
        assert res["status"] == "ok"
        assert res["site_id"] == "SITE10"

    with patch("services.eval_license_automation.settings") as mock_settings:
        mock_settings.JIRA_SITEID_CUSTOM_FIELD = ""
        res = await _write_site_id_to_ticket("UN-10", "SITE10", mock_jira)
        assert res["status"] == "skipped"


@pytest.mark.asyncio
async def test_scenario_1_new_user_success():
    mock_jira = MagicMock()
    mock_jira.add_platform_comment = AsyncMock(return_value={"success": True})
    mock_jira.update_issue = AsyncMock(return_value={"success": True})

    with patch("services.eval_license_automation._get_or_create_entra_group", new_callable=AsyncMock) as mock_grp, \
         patch("services.eval_license_automation._fno_account_exists", new_callable=AsyncMock) as mock_fno_exists, \
         patch("services.eval_license_automation._fno_create_account", new_callable=AsyncMock) as mock_fno_create, \
         patch("services.eval_license_automation._fno_add_sub_account", new_callable=AsyncMock) as mock_fno_sub, \
         patch("services.eval_license_automation._write_site_id_to_ticket", new_callable=AsyncMock) as mock_write_sid, \
         patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("services.eval_license_automation._enterprise_app_targets") as mock_targets, \
         patch("services.eval_license_automation._assign_group_to_enterprise_app", new_callable=AsyncMock) as mock_assign, \
         patch("services.eval_license_automation.settings") as mock_settings, \
         patch("asyncio.sleep", new_callable=AsyncMock):

        mock_settings.ENTRA_GROUP_DELAY_SECONDS = 0
        mock_grp.return_value = {"status": "created", "group_id": "grp-1"}
        mock_fno_exists.return_value = False
        mock_fno_create.return_value = {"status": "created"}
        mock_fno_sub.return_value = {"status": "linked"}
        mock_write_sid.return_value = {"status": "ok"}

        mock_graph.check_user_in_group = AsyncMock(return_value=False)
        mock_graph.add_user_to_group = AsyncMock(return_value=True)
        mock_graph.update_user = AsyncMock(return_value=True)

        mock_targets.return_value = {
            "artifactory_cloud": [{"label": "App1", "servicePrincipalId": "sp-1"}]
        }
        mock_assign.return_value = {"status": "assigned"}

        res = await _scenario_1_new_user(
            issue_key="UN-123",
            user_id="usr-1",
            reporter_email="user@test.com",
            site_id="SITE-1",
            group_display_name="grp-disp",
            jira_client=mock_jira,
            is_gf_eval=False,
        )

        assert res["scenario"] == 1
        assert res["steps"]["create_entra_group"]["status"] == "created"
        assert res["steps"]["create_fno_subaccount"]["status"] == "ok"
        assert res["steps"]["add_user_to_group"]["status"] == "added"
        assert res["steps"]["update_company_name"]["status"] == "ok"


@pytest.mark.asyncio
async def test_scenario_2_existing_user():
    mock_jira = MagicMock()
    mock_jira.add_platform_comment = AsyncMock(return_value={"success": True})

    with patch("services.eval_license_automation._get_entra_group_by_display_name", new_callable=AsyncMock) as mock_grp, \
         patch("services.eval_license_automation._fno_account_exists", new_callable=AsyncMock) as mock_fno_exists, \
         patch("services.eval_license_automation._write_site_id_to_ticket", new_callable=AsyncMock) as mock_write_sid, \
         patch("services.eval_license_automation._enterprise_app_targets") as mock_targets, \
         patch("services.eval_license_automation._assign_group_to_enterprise_app", new_callable=AsyncMock) as mock_assign:

        mock_grp.return_value = {"id": "grp-exist", "displayName": "partner-grp"}
        mock_fno_exists.return_value = True
        mock_write_sid.return_value = {"status": "ok"}
        mock_targets.return_value = {"artifactory_cloud": [{"label": "App1", "servicePrincipalId": "sp-1"}]}
        mock_assign.return_value = {"status": "assigned"}

        res = await _scenario_2_existing_user(
            issue_key="UN-456",
            user_id="usr-2",
            site_id="SITE-2",
            existing_group_name="partner-grp",
            jira_client=mock_jira,
        )

        assert res["scenario"] == 2
        assert res["steps"]["resolve_entra_group"]["status"] == "ok"
        assert res["steps"]["fno_check_and_comment"]["status"] == "ok"


@pytest.mark.asyncio
async def test_scenario_3_existing_siteid_user():
    mock_jira = MagicMock()
    mock_jira.add_platform_comment = AsyncMock(return_value={"success": True})

    with patch("services.eval_license_automation._fno_account_exists", new_callable=AsyncMock) as mock_fno_exists, \
         patch("services.eval_license_automation._write_site_id_to_ticket", new_callable=AsyncMock) as mock_write_sid, \
         patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("services.eval_license_automation._get_entra_group_by_display_name", new_callable=AsyncMock) as mock_grp, \
         patch("services.eval_license_automation._enterprise_app_targets") as mock_targets, \
         patch("services.eval_license_automation._assign_group_to_enterprise_app", new_callable=AsyncMock) as mock_assign:

        mock_fno_exists.side_effect = [False, True]
        mock_write_sid.return_value = {"status": "ok"}
        mock_graph.get_user = AsyncMock(return_value={"companyName": "OLD"})
        mock_graph.update_user = AsyncMock(return_value=True)
        mock_grp.return_value = {"id": "g-3", "displayName": "grp3"}
        mock_targets.return_value = {"artifactory_cloud": [{"label": "App", "servicePrincipalId": "sp-1"}]}
        mock_assign.return_value = {"status": "ok"}

        candidates = [("grp1", "SITE-1"), ("grp2", "SITE-2")]
        res = await _scenario_3_existing_siteid_user(
            issue_key="UN-789",
            user_id="usr-3",
            real_site_id_groups=candidates,
            jira_client=mock_jira,
        )

        assert res["scenario"] == 3
        assert res["steps"]["select_site_id_group"]["selected_site_id"] == "SITE-2"
        assert res["steps"]["select_site_id_group"]["fno_matched"] is True


@pytest.mark.asyncio
async def test_scenario_1_existing_account_and_memberships():
    mock_jira = MagicMock()
    mock_jira.add_platform_comment = AsyncMock(return_value={"success": False})

    with patch("services.eval_license_automation._get_or_create_entra_group", new_callable=AsyncMock) as mock_grp, \
         patch("services.eval_license_automation._fno_account_exists", new_callable=AsyncMock, return_value=True), \
         patch("services.eval_license_automation._fno_add_sub_account", new_callable=AsyncMock, return_value={"status": "linked"}), \
         patch("services.eval_license_automation._write_site_id_to_ticket", new_callable=AsyncMock, return_value={"status": "ok"}), \
         patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("services.eval_license_automation._enterprise_app_targets", return_value={"artifactory_cloud": [
             {"label": "No service principal", "servicePrincipalId": ""}
         ]}), \
         patch("asyncio.sleep", new_callable=AsyncMock):
        mock_grp.return_value = {"status": "already_exists", "group_id": "grp-1"}
        mock_graph.check_user_in_group = AsyncMock(return_value=True)
        mock_graph.update_user = AsyncMock(return_value=False)

        result = await _scenario_1_new_user(
            issue_key="UN-124",
            user_id="usr-1",
            reporter_email="user@test.com",
            site_id="SITE-1",
            group_display_name="grp-disp",
            jira_client=mock_jira,
        )

    assert result["steps"]["create_fno_subaccount"]["account_create"] == "already_exists"
    assert result["steps"]["post_jira_comment"]["status"] == "error"
    assert result["steps"]["add_user_to_group"]["status"] == "already_member"
    assert result["steps"]["update_company_name"]["status"] == "error"
    assert result["steps"]["add_user_to_fno_portal_group"]["status"] == "already_member"
    assert result["steps"]["assign_group_to_cloud_apps"][0]["status"] == "skipped"


@pytest.mark.asyncio
async def test_scenario_1_without_group_id_skips_group_operations():
    with patch("services.eval_license_automation._get_or_create_entra_group", new_callable=AsyncMock, side_effect=RuntimeError("Graph unavailable")), \
         patch("services.eval_license_automation._fno_account_exists", new_callable=AsyncMock, return_value=False), \
         patch("services.eval_license_automation._fno_create_account", new_callable=AsyncMock, return_value={"status": "created"}), \
         patch("services.eval_license_automation._fno_add_sub_account", new_callable=AsyncMock, return_value={"status": "linked"}), \
         patch("services.eval_license_automation._write_site_id_to_ticket", new_callable=AsyncMock, return_value={"status": "ok"}):
        result = await _scenario_1_new_user(
            issue_key="UN-125",
            user_id="usr-1",
            reporter_email="user@test.com",
            site_id="SITE-1",
            group_display_name="grp-disp",
            jira_client=None,
        )

    assert result["steps"]["create_entra_group"]["status"] == "error"
    assert result["steps"]["post_jira_comment"]["status"] == "skipped"
    assert result["steps"]["add_user_to_group"]["status"] == "skipped"
    assert result["steps"]["assign_group_to_cloud_apps"]["status"] == "skipped"


@pytest.mark.asyncio
async def test_scenario_2_missing_group_and_fno_account():
    with patch("services.eval_license_automation._get_entra_group_by_display_name", new_callable=AsyncMock, return_value=None), \
         patch("services.eval_license_automation._fno_account_exists", new_callable=AsyncMock, return_value=False), \
         patch("services.eval_license_automation._write_site_id_to_ticket", new_callable=AsyncMock, return_value={"status": "ok"}):
        result = await _scenario_2_existing_user(
            issue_key="UN-457",
            user_id="usr-2",
            site_id="SITE-2",
            existing_group_name="partner-grp",
            jira_client=None,
        )

    assert result["steps"]["resolve_entra_group"]["status"] == "error"
    assert result["steps"]["fno_check_and_comment"]["status"] == "skipped"
    assert result["steps"]["assign_group_to_cloud_apps"]["status"] == "skipped"


@pytest.mark.asyncio
async def test_scenario_3_fallback_group_already_set_and_unresolved():
    with patch("services.eval_license_automation._fno_account_exists", new_callable=AsyncMock, return_value=False), \
         patch("services.eval_license_automation._write_site_id_to_ticket", new_callable=AsyncMock, return_value={"status": "ok"}), \
         patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("services.eval_license_automation._get_entra_group_by_display_name", new_callable=AsyncMock, return_value=None):
        mock_graph.get_user = AsyncMock(return_value={"companyName": "SITE-1"})
        result = await _scenario_3_existing_siteid_user(
            issue_key="UN-790",
            user_id="usr-3",
            real_site_id_groups=[("partner-1-pyrenees-SITE-1", "SITE-1")],
            jira_client=None,
        )

    assert result["steps"]["select_site_id_group"]["fno_matched"] is False
    assert result["steps"]["update_company_name"]["status"] == "already_set"
    assert result["steps"]["post_jira_comment"]["status"] == "skipped"
    assert result["steps"]["resolve_entra_group"]["status"] == "error"
    assert result["steps"]["assign_group_to_cloud_apps"]["status"] == "skipped"


@pytest.mark.asyncio
async def test_run_dispatch():
    mock_jira = MagicMock()

    with patch("services.eval_license_automation.external_graph_client") as mock_graph, \
         patch("services.eval_license_automation._scenario_1_new_user", new_callable=AsyncMock) as mock_s1, \
         patch("services.eval_license_automation._scenario_2_existing_user", new_callable=AsyncMock) as mock_s2, \
         patch("services.eval_license_automation._scenario_3_existing_siteid_user", new_callable=AsyncMock) as mock_s3:

        mock_graph.search_user = AsyncMock(return_value={"id": "u-123"})
        mock_s1.return_value = {"scenario": 1}
        mock_s2.return_value = {"scenario": 2}
        mock_s3.return_value = {"scenario": 3}

        mock_graph.get_user_group_display_names = AsyncMock(return_value=[])
        res1 = await run("UN-10", "test@mips.com", mock_jira)
        assert res1["scenario"] == 1

        mock_graph.get_user_group_display_names = AsyncMock(return_value=["partner-100-pyrenees-SITE99"])
        res3 = await run("UN-10", "test@mips.com", mock_jira)
        assert res3["scenario"] == 3
