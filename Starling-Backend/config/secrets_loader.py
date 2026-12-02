"""Load secrets from AWS Secrets Manager into os.environ at startup."""

import json
import os

import boto3


def load_secrets_into_environ() -> None:
    secret_id = os.getenv("SECRETS_MANAGER_SECRET_ID")
    if not secret_id:
        return

    region = os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION") or "us-west-2"
    client = boto3.client("secretsmanager", region_name=region)
    response = client.get_secret_value(SecretId=secret_id)
    secrets = json.loads(response["SecretString"])

    for key, value in secrets.items():
        if value is not None:
            os.environ.setdefault(key, str(value))

    print(f"✅ Loaded {len(secrets)} secret(s) from Secrets Manager")
