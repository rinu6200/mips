"""Load secrets from AWS Secrets Manager into os.environ at startup."""

import json
import os

import boto3


def load_secrets_into_environ() -> None:
    _load_tropos_api_key()

    secret_id = os.getenv("SECRETS_MANAGER_SECRET_ID")
    if not secret_id:
        return

    secrets = json.loads(_get_secret_string(secret_id))

    for key, value in secrets.items():
        if value is not None:
            os.environ.setdefault(key, str(value))

    print(f"✅ Loaded {len(secrets)} secret(s) from Secrets Manager")


def _get_secret_string(secret_id: str) -> str:
    region = os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION") or "us-west-2"
    client = boto3.client("secretsmanager", region_name=region)
    return client.get_secret_value(SecretId=secret_id)["SecretString"]


def _load_tropos_api_key() -> None:
    """
    When NOVA_TROPOS_API_KEY_SECRET_ID is set, that secret is the only source of
    NOVA_TROPOS_API_KEY: it replaces a value from .env.local, Elastic Beanstalk or the main secret.
    """
    secret_id = os.getenv("NOVA_TROPOS_API_KEY_SECRET_ID")
    if not secret_id:
        return

    # Blank rather than unset, so that no other source fills it in if the load fails.
    # Tropos then reports "not configured" and the rest of the portal still starts.
    os.environ["NOVA_TROPOS_API_KEY"] = ""
    try:
        os.environ["NOVA_TROPOS_API_KEY"] = _parse_single_value(_get_secret_string(secret_id))
        print(f"✅ Loaded NOVA_TROPOS_API_KEY from {secret_id}")
    except Exception as exc:
        # AWS error code or exception type only: the message could contain part of the secret.
        reason = getattr(exc, "response", {}).get("Error", {}).get("Code") or type(exc).__name__
        print(f"❌ Could not load NOVA_TROPOS_API_KEY from {secret_id}: {reason}")


def _parse_single_value(secret: str) -> str:
    """The secret is either the bare key or a JSON object with the key as its only value."""
    try:
        parsed = json.loads(secret)
    except ValueError:
        parsed = None

    if isinstance(parsed, dict):
        if len(parsed) != 1:
            raise ValueError("expected exactly one value in the secret")
        secret = str(next(iter(parsed.values())) or "")

    secret = secret.strip()
    if not secret:
        raise ValueError("the secret is empty")
    return secret
