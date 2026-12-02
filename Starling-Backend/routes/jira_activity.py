from fastapi import APIRouter, Query, Cookie, HTTPException
from typing import Optional
from utils.session import validate_user_session
from fastapi.responses import StreamingResponse
import boto3
import csv
import io
import os
from boto3.dynamodb.conditions import Key

router = APIRouter()

dynamodb = boto3.resource(
    "dynamodb",
    region_name=os.getenv("AWS_REGION"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"),
)

table = dynamodb.Table(os.getenv("DYNAMODB_TICKET_ACTIVITY_TABLE"))


def get_ticket_activity(ticket_id: str):
    items = []

    response = table.query(
        KeyConditionExpression=Key("ticket_id").eq(ticket_id)
    )
    items.extend(response.get("Items", []))

    while "LastEvaluatedKey" in response:
        response = table.query(
            KeyConditionExpression=Key("ticket_id").eq(ticket_id),
            ExclusiveStartKey=response["LastEvaluatedKey"]
        )
        items.extend(response.get("Items", []))

    return items


@router.get("/export-ticket-activity")
def export_ticket_activity(
    ticket_id: str = Query(...),
    user_session: Optional[str] = Cookie(None)
):
    try:
        validate_user_session(user_session)
    except HTTPException:
        raise
    items = get_ticket_activity(ticket_id)

    if not items:
        return {"message": "No activity found"}

    output = io.StringIO()

    # Collect headers dynamically
    fieldnames = set()
    for item in items:
        fieldnames.update(item.keys())

    fieldnames = list(fieldnames)

    writer = csv.DictWriter(output, fieldnames=fieldnames)
    writer.writeheader()

    for item in items:
        # flatten nested metadata safely
        flat_item = {}

        for k, v in item.items():
            if isinstance(v, dict):
                # flatten 1-level nested dict (metadata)
                for sub_k, sub_v in v.items():
                    val = "Support Request" if isinstance(sub_v, str) and sub_v.strip().lower() == "submit a request or incident" else sub_v
                    flat_item[f"{k}.{sub_k}"] = val
            else:
                val = "Support Request" if isinstance(v, str) and v.strip().lower() == "submit a request or incident" else v
                flat_item[k] = val

        writer.writerow(flat_item)

    output.seek(0)

    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={
            "Content-Disposition": f"attachment; filename={ticket_id}_activity.csv"
        }
    )
