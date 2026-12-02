import asyncio
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from application import app
from services.mips_entitlements_repo import MipsEntitlementsRepo
from services.mips_products_repo import MipsProductsRepo
from services.mips_components_repo import MipsComponentsRepo
from utils.token_verification import (
    get_user_site_groups_mapping,
    is_mips_site_for_user,
    get_account_ids_from_groups,
)
from utils.session import create_session_token


# ---------------------------------------------------------------------------
# Unit tests: Repositories
# ---------------------------------------------------------------------------

def test_mips_entitlements_repo_active_filtering():
    repo = MipsEntitlementsRepo.__new__(MipsEntitlementsRepo)
    repo.table = MagicMock()
    
    today = datetime.now()
    future_date = (today + timedelta(days=30)).strftime("%Y-%m-%d")
    past_date = (today - timedelta(days=30)).strftime("%Y-%m-%d")

    mock_items = [
        {
            "EntitlementNumber": "EN4567",
            "SiteId": "4567",
            "ProductNumber": "C124",
            "EntitlementEndDate": future_date,
        },
        {
            "EntitlementNumber": "EN9999",
            "SiteId": "4567",
            "ProductNumber": "D856",
            "EntitlementEndDate": past_date,  # expired
        },
        {
            "EntitlementNumber": "EN1234",
            "SiteId": "4567",
            "ProductNumber": "V643",
            "EntitlementEndDate": future_date,
        },
    ]

    with patch.object(repo, "get_entitlements_by_site_id", return_value=mock_items):
        active = repo.get_active_entitlements_by_site_id("4567")
        assert len(active) == 2
        active_numbers = repo.get_active_product_numbers_for_site("4567")
        assert active_numbers == ["C124", "V643"]


def test_mips_products_repo_normalization():
    repo = MipsProductsRepo.__new__(MipsProductsRepo)
    raw_item = {
        "ProductNumber": "C124",
        "ProductName": "16500 Core",
        "ComponentIds": ["3", "4", "6"],
    }
    normalized = repo._normalize_product(raw_item)
    assert normalized["product_id"] == "C124"
    assert normalized["product_name"] == "16500 Core"
    assert normalized["components"] == ["3", "4", "6"]


def test_mips_components_repo_normalization():
    repo = MipsComponentsRepo.__new__(MipsComponentsRepo)
    raw_item = {
        "componentId": "1",
        "Link": "dummylink to artifactory/1",
        "component_friendly_name": "GS Component",
    }
    normalized = repo._normalize_component(raw_item)
    assert normalized["componentId"] == "1"
    assert normalized["Link"] == "dummylink to artifactory/1"
    assert normalized["component_friendly_name"] == "GS Component"


# ---------------------------------------------------------------------------
# Unit tests: Group Parsing & Site Classification
# ---------------------------------------------------------------------------

def test_group_mapping_and_mips_detection():
    mock_groups = [
        "partner-1234-mips-4567",
        "partner-1234-pyrenees-9876",
        "some-other-group",
    ]

    async def _run():
        with patch("utils.token_verification.get_user_partner_groups", new_callable=AsyncMock) as mock_get_groups:
            mock_get_groups.return_value = mock_groups
            token_payload = {"email": "test@mips.com"}

            mapping = await get_user_site_groups_mapping(token_payload)
            assert mapping == {"4567": "mips", "9876": "pyrenees"}

            assert await is_mips_site_for_user(token_payload, "4567") is True
            assert await is_mips_site_for_user(token_payload, "9876") is False

            account_ids = await get_account_ids_from_groups(token_payload)
            assert set(account_ids) == {"4567", "9876"}

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# Integration tests: Routes with MIPS flow
# ---------------------------------------------------------------------------

@pytest.fixture
def client():
    return TestClient(app)


def test_mips_entitlement_orders_paginated(client):
    user_email = "customer@example.com"
    session_token = create_session_token(
        email=user_email,
        groups=["grp-1"],
        display_name="Customer User",
    )

    with (
        patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock) as mock_accs,
        patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock) as mock_is_mips,
        patch("routes.fno.get_mips_entitlements_repo") as mock_ent_repo_fn,
        patch("routes.fno.get_mips_products_repo") as mock_prod_repo_fn,
        patch("routes.fno.get_fno_client") as mock_fno_client,
    ):
        mock_accs.return_value = ["4567"]
        mock_is_mips.return_value = True

        mock_ent_repo = MagicMock()
        mock_ent_repo.get_active_product_numbers_for_site.return_value = ["C124"]
        mock_ent_repo_fn.return_value = mock_ent_repo

        mock_prod_repo = MagicMock()
        mock_prod_repo.get_products_by_numbers.return_value = [
            {
                "product_id": "C124",
                "ProductNumber": "C124",
                "product_name": "MIPS C124 Core",
                "product_line": "MIPS Products",
                "product_family": "Compute",
                "components": ["3", "4", "6"],
            }
        ]
        mock_prod_repo_fn.return_value = mock_prod_repo

        response = client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["4567"]},
            cookies={"user_session": session_token},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert "C124" in data["products"]
        assert data["products"]["C124"]["productName"] == "MIPS C124 Core"
        # Verify FNO client was NOT called
        mock_fno_client.assert_not_called()


def test_mips_product_detail(client):
    user_email = "customer@example.com"
    session_token = create_session_token(
        email=user_email,
        groups=["grp-1"],
        display_name="Customer User",
    )

    with (
        patch("routes.fno.get_mips_products_repo") as mock_prod_repo_fn,
        patch("routes.fno.get_mips_components_repo") as mock_comp_repo_fn,
    ):
        mock_prod_repo = MagicMock()
        mock_prod_repo.get_product_by_number.return_value = {
            "product_id": "C124",
            "ProductNumber": "C124",
            "product_name": "MIPS C124 Core",
            "product_description": "C124 Product Description",
            "components": ["3", "4"],
        }
        mock_prod_repo_fn.return_value = mock_prod_repo

        mock_comp_repo = MagicMock()
        mock_comp_repo.get_components_by_ids.return_value = [
            {
                "componentId": "3",
                "component_friendly_name": "MIPS GS Component",
                "Link": "https://artifactory.example.com/artifactory/repo/c124/comp3.tar.gz",
            },
            {
                "componentId": "4",
                "component_friendly_name": "MIPS Docs Component",
                "DeliverablePostedDate": "2026-08-27 15:22:23.787",
                "file_metadata": {
                    "folders": {
                        "v1.0": [
                            {"name": "manual.pdf", "path": "repo/c124/manual.pdf"}
                        ]
                    }
                }
            }
        ]
        mock_comp_repo_fn.return_value = mock_comp_repo

        response = client.get(
            "/api/fno/product/C124",
            cookies={"user_session": session_token},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["product"]["productId"] == "C124"
        assert len(data["product"]["components"]) == 2
        comp3 = data["product"]["components"][0]
        assert comp3["componentId"] == "3"
        assert comp3["folders"][0]["files"][0]["name"] == "comp3.tar.gz"
        comp4 = data["product"]["components"][1]
        assert comp4["deliverablePostedDate"] == "2026-08-27 15:22:23.787"
        assert comp4["folders"][0]["deliverablePostedDate"] == "2026-08-27 15:22:23.787"
        assert comp4["folders"][0]["files"][0]["deliverablePostedDate"] == "2026-08-27 15:22:23.787"
