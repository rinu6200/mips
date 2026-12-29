"""Teamcenter fields -> Product Master, BOM and BOF (DynamoDB) columns."""

from typing import Any

from pydantic import BaseModel

from features.integrations.schemas import (
    TeamcenterComponent,
    TeamcenterFeature,
    TeamcenterFeatureVersion,
    TeamcenterProduct,
)

# LastStatus and LCAStatus are deliberately absent: their values ("Arm0Released",
# "Working status") do not match Lifecycle (Active / Inactive / EOL) and LCAStatus
# (Yes / No). Add them once the value mapping is confirmed.
PRODUCT_FIELD_TO_COLUMN = {
    "ObjectName": "Name",
    "ECCN": "ExportControl_ECCN",
    "CreationDate": "Created",
    "LastModDate": "Modified",
    "LastModUser": "Modified By",
    "BaseAddOn": "Base_Add-on",
    "Price": "Price",
    "Currency": "Currency",
    "ProductType": "ProductType",
    "LCAReason": "LCAReason",
    "LCAEndDate": "LCAEndDate",
    "ValuePoolCls": "ValuePoolClassification",
    "SalesAppr": "SalesApproval",
    "SalesStatus": "SalesStatus",
    "SalesInstruction": "SalesInstructions",
    "ASILCompliant": "IP_ASILCompliant",
    "CountryofOrigin": "Country_of_ Origin",
    "UnitGroup": "Unit_Group",
    "DefaultUnit": "Default_Unit",
    "ProductFamily": "Family",
    "ProductCategory": "Line",
    "BusinessUnit": "MIPS_Business_Unit",
}

# Columns this feed does not write. Every existing record has all of them, so a new
# product gets them too; on an existing product they are left exactly as they are.
_UNMAPPED_COLUMNS = (
    "Support_Product L1", "BU", "Recommended Name", "Description", "Lifecycle",
    "GF License", "GF License Date", "ProductSource", "AccountAssignmentGroup",
    "ECSDate", "LCAStatus", "EOLDate", "IP_Type", "IsTempKeyAllowed", "ShippedFrom",
    "RecStatus", "PMM_UserId", "RoyaltyCollectingProductId", "RoyaltyCollectingProduct",
    "Fee", "Inbound_Type", "Category", "Applicable", "IP_Protocol", "IP_SubProtocol",
    "Decimals_Supported",
)
NEW_PRODUCT_DEFAULTS = {
    **{column: "" for column in (*PRODUCT_FIELD_TO_COLUMN.values(), *_UNMAPPED_COLUMNS)},
    "IsDeleted": "N",
}


# ProductID and ISCComponentID are the table key (ParentProductId + ComponentProductId).
COMPONENT_FIELD_TO_COLUMN = {
    "ISCComponentName": "ComponentDescription",
    "LastDateModified": "Modified",
}

# ComponentProductQty is deliberately absent: Teamcenter does not send a quantity yet,
# so a new row has none (the page shows it blank) and an existing row keeps its value.
NEW_COMPONENT_DEFAULTS = {
    "ComponentDescription": "",
    "Modified": "",
    "Item_Number": "",
    "RecStatus": "Active",
    "IsDeleted": "N",
}


# ProductID and FeaturesName are the table key (Material + Feature_Name).
FEATURE_VERSION_FIELD_TO_COLUMN = {"FeatureVersionName": "Version_Description"}
FEATURE_FIELD_TO_COLUMN = {"Quantity": "Qty"}

# Every BOF column the feed does not write, left blank on a new row because Teamcenter
# does not send them (licensing settings such as Primary_Daemon are not guessed).
# Qty is absent for the same reason as ComponentProductQty: no value until one is sent.
NEW_FEATURE_DEFAULTS = {
    column: ""
    for column in (
        "Versions", "Version_Description", "Version_Status", "Version_Start_Date",
        "Version_End_Date", "Primary_Daemon", "Sec_Daemon", "CVD_Flag", "TK?", "Sa.Status",
        "BOF_Status", "Feature_Status", "TK_2?", "Primary_Fe", "IsDeleted",
    )
}


def _sent_values(model: BaseModel, field_to_column: dict[str, str]) -> dict[str, Any]:
    """Columns to write. Fields that are missing, null or empty are left out (0 is kept)."""
    values = {column: getattr(model, field) for field, column in field_to_column.items()}
    return {column: value for column, value in values.items() if value not in (None, "")}


def to_master_columns(product: TeamcenterProduct) -> dict[str, str]:
    return _sent_values(product, PRODUCT_FIELD_TO_COLUMN)


def to_bom_columns(component: TeamcenterComponent) -> dict[str, str]:
    return _sent_values(component, COMPONENT_FIELD_TO_COLUMN)


def to_bof_columns(version: TeamcenterFeatureVersion, feature: TeamcenterFeature) -> dict[str, Any]:
    return {
        **_sent_values(version, FEATURE_VERSION_FIELD_TO_COLUMN),
        **_sent_values(feature, FEATURE_FIELD_TO_COLUMN),
    }


def unsaved_fields(model: BaseModel) -> list[str]:
    """Names of fields that were sent with a value but have no column to go to."""
    return sorted(name for name, value in (model.model_extra or {}).items() if value not in (None, ""))
