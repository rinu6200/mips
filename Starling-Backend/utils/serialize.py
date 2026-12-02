from decimal import Decimal
 
 
def deserialize_dynamodb_item(item):
    def _deserialize(value):
        if "S" in value:
            return value["S"]
        if "N" in value:
            return int(value["N"]) if value["N"].isdigit() else float(value["N"])
        if "BOOL" in value:
            return value["BOOL"]
        if "L" in value:
            return [_deserialize(v) for v in value["L"]]
        if "M" in value:
            return {k: _deserialize(v) for k, v in value["M"].items()}
        if "NULL" in value:
            return None
        return value
 
    return {k: _deserialize(v) for k, v in item.items()}