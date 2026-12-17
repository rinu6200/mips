"""
Teamcenter → Boomi → Starling Product Master feed.

Current stage: messages are authenticated, checked against the agreed envelope,
logged and acknowledged with 202. Nothing is written to the Product Master / BOM /
BOF tables until the payload is final.
"""

from datetime import datetime, timezone

from features.integrations.schemas import ProductMasterEvent
from utils.integration_auth import IntegrationClient
from utils.logger import logger

_LOG_PREFIX = "[product_master_feed_service] [accept_product_master_event]"


def accept_product_master_event(event: ProductMasterEvent, caller: IntegrationClient) -> dict:
    product = event.Product
    extra_product_fields = sorted((product.model_extra or {}).keys())

    logger.info(
        f"{_LOG_PREFIX} received correlationId={event.CorrelationId} "
        f"productId={product.ProductId} azp={caller.client_id} "
        f"eventTimestamp={event.EventTimestamp.isoformat() if event.EventTimestamp else None} "
        f"productFields={extra_product_fields}"
    )

    return {
        "status": "Accepted",
        "correlationId": event.CorrelationId,
        "productId": product.ProductId,
        "receivedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "message": "Received. Product Master sync is not enabled yet, so no data was changed.",
    }
