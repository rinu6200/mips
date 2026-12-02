import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from utils.session import create_session_token
from utils.token_verification import is_pyrenees_site_for_user, is_mips_site_for_user


@pytest.mark.asyncio
async def test_is_pyrenees_site_for_user():
    token_payload = {
        "groups": [
            "partner-logoA-pyrenees-site123",
            "partner-logoB-mips-site456",
        ]
    }
    with patch("utils.token_verification.get_user_partner_groups", new_callable=AsyncMock) as mock_groups:
        mock_groups.return_value = token_payload["groups"]
        
        assert await is_pyrenees_site_for_user(token_payload, "site123") is True
        assert await is_pyrenees_site_for_user(token_payload, "site456") is False
        assert await is_pyrenees_site_for_user(token_payload, "nonexistent") is False
        
        assert await is_mips_site_for_user(token_payload, "site456") is True
        assert await is_mips_site_for_user(token_payload, "site123") is False

        # Multiple account IDs / collections
        assert await is_pyrenees_site_for_user(token_payload, ["site123", "site456"]) is True
        assert await is_pyrenees_site_for_user(token_payload, ["site456", "nonexistent"]) is False
        assert await is_pyrenees_site_for_user(token_payload, []) is False
        assert await is_pyrenees_site_for_user(token_payload, None) is False

        assert await is_mips_site_for_user(token_payload, ["site123", "site456"]) is True
        assert await is_mips_site_for_user(token_payload, ["site123", "nonexistent"]) is False
        assert await is_mips_site_for_user(token_payload, []) is False
        assert await is_mips_site_for_user(token_payload, None) is False


def test_pyrenees_entitlement_orders_paginated_always_shows_both_utilities(test_client):
    user_email = "pyrenees_customer@example.com"
    session_token = create_session_token(
        email=user_email,
        groups=["grp-pyrenees"],
        display_name="Pyrenees User",
    )

    with (
        patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock) as mock_accs,
        patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock) as mock_is_mips,
        patch("routes.fno.is_pyrenees_site_for_user", new_callable=AsyncMock) as mock_is_pyrenees,
        patch("routes.fno.get_fno_client") as mock_fno_client_fn,
        patch("routes.fno.extract_part_ids_from_entitlement_orders") as mock_extract_parts,
        patch("routes.fno.fetch_downloads_for_part_ids") as mock_fetch_downloads,
    ):
        mock_accs.return_value = ["site123"]
        mock_is_mips.return_value = False
        mock_is_pyrenees.return_value = True

        mock_fno_client = MagicMock()
        mock_fno_client.fetch_entitlement_orders = AsyncMock(
            return_value={"activatableItem": [{"some": "item"}]}
        )
        mock_fno_client_fn.return_value = mock_fno_client

        # Part numbers do NOT end in -1 or -0
        mock_extract_parts.return_value = ["PART_ABC", "PART_XYZ-2"]
        mock_fetch_downloads.return_value = {
            "PART_ABC": [
                {
                    "product_id": "PROD_ABC",
                    "product_name": "Product ABC",
                    "product_line": "Core Line",
                    "product_family": "Core Family",
                }
            ]
        }

        response = test_client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["site123"]},
            cookies={"user_session": session_token},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        # Both MIPSLMD-1 and SNYPS-0 must be injected for Pyrenees user
        assert "MIPSLMD-1" in data["products"]
        assert data["products"]["MIPSLMD-1"]["productName"] == "MIPS License Utilities"
        assert "SNYPS-0" in data["products"]
        assert data["products"]["SNYPS-0"]["productName"] == "Synopsys License Utilities"


def test_pyrenees_entitlement_orders_paginated_hides_utilities_when_zero_entitlements(test_client):
    user_email = "pyrenees_customer@example.com"
    session_token = create_session_token(
        email=user_email,
        groups=["grp-pyrenees"],
        display_name="Pyrenees User",
    )

    with (
        patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock) as mock_accs,
        patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock) as mock_is_mips,
        patch("routes.fno.is_pyrenees_site_for_user", new_callable=AsyncMock) as mock_is_pyrenees,
        patch("routes.fno.get_fno_client") as mock_fno_client_fn,
        patch("routes.fno.extract_part_ids_from_entitlement_orders") as mock_extract_parts,
        patch("routes.fno.fetch_downloads_for_part_ids") as mock_fetch_downloads,
    ):
        mock_accs.return_value = ["site123"]
        mock_is_mips.return_value = False
        mock_is_pyrenees.return_value = True

        mock_fno_client = MagicMock()
        mock_fno_client.fetch_entitlement_orders = AsyncMock(
            return_value={"activatableItem": []}
        )
        mock_fno_client_fn.return_value = mock_fno_client

        # Zero entitlements
        mock_extract_parts.return_value = []
        mock_fetch_downloads.return_value = {}

        response = test_client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["site123"]},
            cookies={"user_session": session_token},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        # Neither MIPSLMD-1 nor SNYPS-0 should be injected when 0 entitlements
        assert "MIPSLMD-1" not in data["products"]
        assert "SNYPS-0" not in data["products"]


def test_non_pyrenees_user_requires_dash_suffixes(test_client):
    user_email = "regular_customer@example.com"
    session_token = create_session_token(
        email=user_email,
        groups=["grp-other"],
        display_name="Other User",
    )

    with (
        patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock) as mock_accs,
        patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock) as mock_is_mips,
        patch("routes.fno.is_pyrenees_site_for_user", new_callable=AsyncMock) as mock_is_pyrenees,
        patch("routes.fno.get_fno_client") as mock_fno_client_fn,
        patch("routes.fno.extract_part_ids_from_entitlement_orders") as mock_extract_parts,
        patch("routes.fno.fetch_downloads_for_part_ids") as mock_fetch_downloads,
    ):
        mock_accs.return_value = ["site123"]
        mock_is_mips.return_value = False
        mock_is_pyrenees.return_value = False  # Not a Pyrenees partner group user

        mock_fno_client = MagicMock()
        mock_fno_client.fetch_entitlement_orders = AsyncMock(
            return_value={"activatableItem": [{"some": "item"}]}
        )
        mock_fno_client_fn.return_value = mock_fno_client

        # Part numbers do NOT end in -1 or -0
        mock_extract_parts.return_value = ["PART_ABC", "PART_XYZ-2"]
        mock_fetch_downloads.return_value = {
            "PART_ABC": [
                {
                    "product_id": "PROD_ABC",
                    "product_name": "Product ABC",
                    "product_line": "Core Line",
                    "product_family": "Core Family",
                }
            ]
        }

        response = test_client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["site123"]},
            cookies={"user_session": session_token},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        # For non-Pyrenees user, without -1 or -0 suffixes, utilities should NOT be present
        assert "MIPSLMD-1" not in data["products"]
        assert "SNYPS-0" not in data["products"]


def test_pyrenees_entitlement_orders_with_multiple_account_ids(test_client):
    user_email = "pyrenees_customer@example.com"
    session_token = create_session_token(
        email=user_email,
        groups=["partner-logoA-pyrenees-site123"],
        display_name="Pyrenees User",
    )

    with (
        patch("utils.token_verification.get_user_partner_groups", new_callable=AsyncMock) as mock_groups,
        patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock) as mock_accs,
        patch("routes.fno.get_fno_client") as mock_fno_client_fn,
        patch("routes.fno.extract_part_ids_from_entitlement_orders") as mock_extract_parts,
        patch("routes.fno.fetch_downloads_for_part_ids") as mock_fetch_downloads,
    ):
        mock_groups.return_value = ["partner-logoA-pyrenees-site123"]
        mock_accs.return_value = ["site123", "site456"]

        mock_fno_client = MagicMock()
        mock_fno_client.fetch_entitlement_orders = AsyncMock(
            return_value={"activatableItem": [{"some": "item"}]}
        )
        mock_fno_client_fn.return_value = mock_fno_client

        mock_extract_parts.return_value = ["PART_ABC"]
        mock_fetch_downloads.return_value = {
            "PART_ABC": [
                {
                    "product_id": "PROD_ABC",
                    "product_name": "Product ABC",
                    "product_line": "Core Line",
                    "product_family": "Core Family",
                }
            ]
        }

        response = test_client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["site123", "site456"]},
            cookies={"user_session": session_token},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert "MIPSLMD-1" in data["products"]
        assert "SNYPS-0" in data["products"]


