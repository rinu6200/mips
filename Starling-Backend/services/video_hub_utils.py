import os
import re


def human_title(s3_key: str) -> str:
    """Derive a clean display title from an S3 object key."""
    name = s3_key.rstrip("/").split("/")[-1]
    name = os.path.splitext(name)[0]
    name = re.sub(r"[_\-]+", " ", name)
    name = re.sub(r"([a-z])([A-Z])", r"\1 \2", name)
    name = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1 \2", name)
    return name.strip()


def infer_category(s3_key: str, prefix: str = "evalportal_training/videos/") -> str:
    """Infer video category from subdirectory path structure."""
    clean_key = (s3_key or "").strip("/")
    if not clean_key:
        return "Training"
    parts = clean_key.split("/")
    clean_prefix = (prefix or "").strip("/")
    prefix_parts = clean_prefix.split("/") if clean_prefix else []
    relative = (
        parts[len(prefix_parts) :]
        if prefix_parts and parts[: len(prefix_parts)] == prefix_parts
        else parts
    )
    if len(relative) >= 2:
        return relative[0].replace("_", " ").strip() or "Training"
    return "Training"
