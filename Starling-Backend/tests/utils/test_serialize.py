import pytest
from utils.serialize import deserialize_dynamodb_item

def test_deserialize_dynamodb_item_basic():
    # Test strings, numbers, bools, and nulls
    item = {
        "id": {"S": "test-id"},
        "count": {"N": "42"},
        "pi": {"N": "3.14"},
        "active": {"BOOL": True},
        "empty": {"NULL": True},
        "none": {"S": ""}
    }
    
    expected = {
        "id": "test-id",
        "count": 42,
        "pi": 3.14,
        "active": True,
        "empty": None,
        "none": ""
    }
    
    assert deserialize_dynamodb_item(item) == expected

def test_deserialize_dynamodb_item_list():
    # Test lists (L)
    item = {
        "tags": {"L": [{"S": "python"}, {"N": "3"}]}
    }
    
    expected = {
        "tags": ["python", 3]
    }
    
    assert deserialize_dynamodb_item(item) == expected

def test_deserialize_dynamodb_item_map():
    # Test maps (M)
    item = {
        "metadata": {
            "M": {
                "created_by": {"S": "admin"},
                "version": {"N": "1"}
            }
        }
    }
    
    expected = {
        "metadata": {
            "created_by": "admin",
            "version": 1
        }
    }
    
    assert deserialize_dynamodb_item(item) == expected

def test_deserialize_dynamodb_item_fallback():
    # Test fallback behavior for values without DynamoDB type descriptors
    item = {
        "raw_field": "just_a_string"
    }
    
    expected = {
        "raw_field": "just_a_string"
    }
    
    assert deserialize_dynamodb_item(item) == expected
