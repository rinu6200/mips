"""
Teamcenter → Boomi → Starling Product Master feed.

Product details are written to the Product Master table, components to the BOM table
and features to the BOF table, one row each. Nothing is deleted: a component or
feature missing from a message is left as it is.
"""

from collections import Counter
from functools import lru_cache

from features.integrations.schemas import ProductMasterEvent
from features.integrations.services.product_master_mapping import (
    NEW_COMPONENT_DEFAULTS,
    NEW_FEATURE_DEFAULTS,
    NEW_PRODUCT_DEFAULTS,
    to_bof_columns,
    to_bom_columns,
    to_master_columns,
    unsaved_fields,
)
from services.product_repo import ProductBofRepo, ProductBomRepo, ProductMasterRepo
from utils.integration_auth import IntegrationClient
from utils.logger import logger

_LOG_PREFIX = "[product_master_feed_service] [process_product_master_event]"

_PRODUCT_MESSAGES = {
    "Created": "Product created.",
    "Updated": "Product updated.",
    "Ignored": "A newer message was already applied to this product, so no data was changed.",
}


@lru_cache(maxsize=1)
def _master_repo() -> ProductMasterRepo:
    return ProductMasterRepo()


@lru_cache(maxsize=1)
def _bom_repo() -> ProductBomRepo:
    return ProductBomRepo()


@lru_cache(maxsize=1)
def _bof_repo() -> ProductBofRepo:
    return ProductBofRepo()


def _summary(label: str, counts: Counter) -> str:
    return (
        f"{label}: {counts['Created']} created, {counts['Updated']} updated, "
        f"{counts['Ignored']} ignored."
    )


def _overall_status(outcomes: list[str]) -> str:
    """Accepted: nothing to save. Created / Ignored: every row was. Otherwise Updated."""
    if not outcomes:
        return "Accepted"
    if all(outcome == "Ignored" for outcome in outcomes):
        return "Ignored"
    if all(outcome == "Created" for outcome in outcomes):
        return "Created"
    return "Updated"


def process_product_master_event(event: ProductMasterEvent, caller: IntegrationClient) -> dict:
    request = event.Request
    product = request.Product
    components = request.Components
    versions = request.FeatureVersions

    logger.info(
        f"{_LOG_PREFIX} received productId={product.ProductID if product else None} "
        f"azp={caller.client_id} time={request.Time} components={len(components)} "
        f"featureVersions={len(versions)} "
        f"fieldsNotSaved={unsaved_fields(product) if product else []} "
        f"componentFieldsNotSaved={sorted({f for c in components for f in unsaved_fields(c)})} "
        f"featureVersionFieldsNotSaved={sorted({f for v in versions for f in unsaved_fields(v)})} "
        f"featureFieldsNotSaved="
        f"{sorted({f for v in versions for feat in v.Features for f in unsaved_fields(feat)})}"
    )

    outcomes: list[str] = []
    messages: list[str] = []

    if product:
        product_status = _master_repo().apply_feed_update(
            product_id=product.ProductID,
            columns=to_master_columns(product),
            defaults=NEW_PRODUCT_DEFAULTS,
            message_time=request.Time,
        )
        logger.info(f"{_LOG_PREFIX} product {product_status} productId={product.ProductID}")
        outcomes.append(product_status)
        messages.append(_PRODUCT_MESSAGES[product_status])

    if components:
        counts: Counter = Counter()
        for component in components:
            component_status = _bom_repo().apply_feed_update(
                parent_product_id=component.ProductID,
                component_product_id=component.ISCComponentID,
                columns=to_bom_columns(component),
                defaults=NEW_COMPONENT_DEFAULTS,
                message_time=request.Time,
            )
            counts[component_status] += 1
            outcomes.append(component_status)
        logger.info(
            f"{_LOG_PREFIX} components created={counts['Created']} "
            f"updated={counts['Updated']} ignored={counts['Ignored']}"
        )
        messages.append(_summary("Components", counts))

    features = [(version, feature) for version in versions for feature in version.Features]
    if features:
        counts = Counter()
        for version, feature in features:
            feature_status = _bof_repo().apply_feed_update(
                material=version.ProductID,
                feature_name=feature.FeaturesName,
                columns=to_bof_columns(version, feature),
                defaults=NEW_FEATURE_DEFAULTS,
                message_time=request.Time,
            )
            counts[feature_status] += 1
            outcomes.append(feature_status)
        logger.info(
            f"{_LOG_PREFIX} features created={counts['Created']} "
            f"updated={counts['Updated']} ignored={counts['Ignored']}"
        )
        messages.append(_summary("Features", counts))

    if not outcomes:
        messages.append("Received. No data was changed.")

    return {"status": _overall_status(outcomes), "message": " ".join(messages)}
