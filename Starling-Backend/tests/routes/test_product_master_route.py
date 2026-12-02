from unittest.mock import patch
from fastapi.testclient import TestClient
from application import app

client = TestClient(app)

@patch("routes.product_master.validate_session")
@patch("routes.product_master.service.search_master")
def test_search_master_route(mock_search, mock_val):
    mock_search.return_value = {"items": [], "total": 0}
    response = client.get("/api/products/master?query=test")
    assert response.status_code == 200
    assert response.json()["total"] == 0

@patch("routes.product_master.validate_session")
@patch("routes.product_master.service.search_bom")
def test_search_bom_route(mock_search, mock_val):
    mock_search.return_value = {"items": [], "total": 0}
    response = client.get("/api/products/bom?query=test")
    assert response.status_code == 200
    assert response.json()["total"] == 0

@patch("routes.product_master.validate_session")
@patch("routes.product_master.service.search_paginated_v1_new")
def test_search_bof_route(mock_search, mock_val):
    mock_search.return_value = {"items": [], "total": 0}
    response = client.get("/api/products/bof?query=test")
    assert response.status_code == 200
    assert response.json()["total"] == 0

@patch("routes.product_master.validate_session")
@patch("routes.product_master.service.search_bof_all")
def test_search_bof_all_route(mock_search, mock_val):
    mock_search.return_value = {"features": [], "total": 0}
    response = client.get("/api/products/bof_all?query=test")
    assert response.status_code == 200
    assert response.json()["total"] == 0

def test_upload_excel_route_removed():
    response = client.post("/api/upload-excel")
    assert response.status_code == 404
