"""
Request models for system-integration endpoints.

Teamcenter sends three kinds of message through Boomi, all in the same `Request`
wrapper: the full product, components only, and feature versions only. The sections
a message does not use arrive empty (`{}` / `[]`).

Values are normalised here to the formats the Product Master, BOM and BOF tables
already hold, so a bad value is reported as a 400 naming the field.

All dates and times arrive in ISO 8601 UTC (`2026-12-17T10:32:28Z`), as agreed with
Teamcenter on 2026-12-18. A value without a timezone is rejected, because it cannot
be ordered reliably against other messages.
"""

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator

_DATE_FORMAT_ERROR = "must be an ISO 8601 UTC date and time like 2026-12-17T10:32:28Z"


def _parse_datetime(value: str) -> datetime:
    """ISO 8601 with a timezone (`Z` or an offset), returned as naive UTC."""
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        raise ValueError(_DATE_FORMAT_ERROR) from None
    if parsed.tzinfo is None:
        raise ValueError(_DATE_FORMAT_ERROR)
    return parsed.astimezone(timezone.utc).replace(tzinfo=None)


def _to_iso_datetime(value: Optional[str]) -> Optional[str]:
    """`2026-12-17T10:32:28`, as stored in Created / Modified."""
    return _parse_datetime(value).isoformat(timespec="seconds") if value else value


def _to_us_date(value: Optional[str]) -> Optional[str]:
    """`12/31/2026`, as stored in LCAEndDate."""
    if not value:
        return value
    parsed = _parse_datetime(value)
    return f"{parsed.month}/{parsed.day}/{parsed.year}"


def _to_plain_price(value: Optional[str]) -> Optional[str]:
    """`12345.000000` -> `12345`, `0.010000` -> `0.01`."""
    if not value:
        return value
    try:
        price = Decimal(value)
    except InvalidOperation:
        raise ValueError("must be a number") from None
    if not price.is_finite() or price < 0:
        raise ValueError("must be a number, zero or greater")
    text = f"{price:f}"
    return text.rstrip("0").rstrip(".") if "." in text else text


def _to_whole_number(value: Optional[str]) -> Optional[int]:
    """`"2"` -> `2`, as stored in Qty (a DynamoDB number)."""
    if value is None or value == "":
        return None
    try:
        number = Decimal(value)
    except InvalidOperation:
        raise ValueError("must be a whole number") from None
    if not number.is_finite() or number < 0 or number != number.to_integral_value():
        raise ValueError("must be a whole number, zero or greater")
    return int(number)


def _fix_apostrophe(value: Optional[str]) -> Optional[str]:
    """Teamcenter sends "Req`d" where the stored values are "Req'd"."""
    return value.replace("`", "'") if value else value


IsoDateTime = Annotated[Optional[str], AfterValidator(_to_iso_datetime)]
UsDate = Annotated[Optional[str], AfterValidator(_to_us_date)]
PlainPrice = Annotated[Optional[str], AfterValidator(_to_plain_price)]
ApostropheText = Annotated[Optional[str], AfterValidator(_fix_apostrophe)]
WholeNumber = Annotated[Optional[str], AfterValidator(_to_whole_number)]


class TeamcenterProduct(BaseModel):
    """Product fields Starling stores. Anything else is kept in `model_extra` and not saved."""

    model_config = ConfigDict(extra="allow", str_strip_whitespace=True, coerce_numbers_to_str=True)

    ProductID: str = Field(min_length=1, max_length=64)
    ObjectName: str = Field(min_length=1)
    ECCN: Optional[str] = None
    CreationDate: IsoDateTime = None
    LastModDate: IsoDateTime = None
    LastModUser: Optional[str] = None
    BaseAddOn: Optional[str] = None
    Price: PlainPrice = None
    Currency: Optional[str] = None
    ProductType: Optional[str] = None
    LCAReason: Optional[str] = None
    LCAEndDate: UsDate = None
    ValuePoolCls: Optional[str] = None
    SalesAppr: ApostropheText = None
    SalesStatus: Optional[str] = None
    SalesInstruction: Optional[str] = None
    ASILCompliant: Optional[str] = None
    CountryofOrigin: Optional[str] = None
    UnitGroup: Optional[str] = None
    DefaultUnit: Optional[str] = None
    ProductFamily: Optional[str] = None
    ProductCategory: Optional[str] = None
    BusinessUnit: Optional[str] = None


class TeamcenterComponent(BaseModel):
    """One BOM row. The table key is ProductID + ISCComponentID."""

    model_config = ConfigDict(extra="allow", str_strip_whitespace=True, coerce_numbers_to_str=True)

    ProductID: str = Field(min_length=1, max_length=64)
    ISCComponentID: str = Field(min_length=1, max_length=64)
    ISCComponentName: Optional[str] = None
    LastDateModified: IsoDateTime = None


class TeamcenterFeature(BaseModel):
    """One BOF row, together with its feature version. The table key is ProductID + FeaturesName."""

    model_config = ConfigDict(extra="allow", str_strip_whitespace=True, coerce_numbers_to_str=True)

    FeaturesName: str = Field(min_length=1, max_length=128)
    Quantity: WholeNumber = None


class TeamcenterFeatureVersion(BaseModel):
    """FeatureVersionID and FeatureVersionRevID have no column yet, so they stay in model_extra."""

    model_config = ConfigDict(extra="allow", str_strip_whitespace=True, coerce_numbers_to_str=True)

    ProductID: str = Field(min_length=1, max_length=64)
    FeatureVersionName: Optional[str] = None
    Features: list[TeamcenterFeature] = []

    @field_validator("Features", mode="before")
    @classmethod
    def _null_is_empty_list(cls, value: Any) -> Any:
        return [] if value is None else value


class TeamcenterRequest(BaseModel):
    model_config = ConfigDict(extra="allow", str_strip_whitespace=True)

    ExternalSource: Optional[str] = Field(default=None, max_length=64)
    TargetSystem: Optional[str] = Field(default=None, max_length=64)
    Time: str = Field(min_length=1)
    Product: Optional[TeamcenterProduct] = None
    Components: list[TeamcenterComponent] = []
    FeatureVersions: list[TeamcenterFeatureVersion] = []

    @field_validator("Product", mode="before")
    @classmethod
    def _empty_product_is_none(cls, value: Any) -> Any:
        return None if value == {} else value

    @field_validator("Components", "FeatureVersions", mode="before")
    @classmethod
    def _null_is_empty_list(cls, value: Any) -> Any:
        return [] if value is None else value

    @field_validator("Time")
    @classmethod
    def _normalise_time(cls, value: str) -> str:
        return _to_iso_datetime(value)

    @field_validator("Components")
    @classmethod
    def _one_row_per_component(cls, components: list[TeamcenterComponent]) -> list[TeamcenterComponent]:
        # Teamcenter treats ISCComponentID + ISCComponentName as unique, but the BOM table
        # holds one row per ProductID + ISCComponentID. Reject rather than let one row
        # silently overwrite the other.
        first_seen: dict[tuple[str, str], int] = {}
        for index, component in enumerate(components):
            key = (component.ProductID, component.ISCComponentID)
            if key in first_seen:
                raise ValueError(
                    f"rows {first_seen[key]} and {index} have the same ProductID {key[0]} "
                    f"and ISCComponentID {key[1]}; Starling stores one row per pair"
                )
            first_seen[key] = index
        return components

    @field_validator("FeatureVersions")
    @classmethod
    def _one_row_per_feature(cls, versions: list[TeamcenterFeatureVersion]) -> list[TeamcenterFeatureVersion]:
        # The BOF table holds one row per ProductID + FeaturesName, across all versions.
        first_seen: dict[tuple[str, str], str] = {}
        for v_index, version in enumerate(versions):
            for f_index, feature in enumerate(version.Features):
                key = (version.ProductID, feature.FeaturesName)
                where = f"{v_index}.Features.{f_index}"
                if key in first_seen:
                    raise ValueError(
                        f"features {first_seen[key]} and {where} have the same ProductID {key[0]} "
                        f"and FeaturesName {key[1]}; Starling stores one row per pair"
                    )
                first_seen[key] = where
        return versions

    @model_validator(mode="after")
    def _has_content(self) -> "TeamcenterRequest":
        if not (self.Product or self.Components or self.FeatureVersions):
            raise ValueError("must contain Product, Components or FeatureVersions")
        return self


class ProductMasterEvent(BaseModel):
    Request: TeamcenterRequest
