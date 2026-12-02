"""ECR pull credential vending via STS assume-role."""

from __future__ import annotations

import base64
import json
from typing import Any

import boto3


def vend_pull_credentials(
    *,
    role_arn: str,
    account_id: str,
    region: str,
    repository_name: str,
    session_name: str,
) -> dict[str, Any]:
    repository_arn = f"arn:aws:ecr:{region}:{account_id}:repository/{repository_name}"
    policy = {
        "Version": "2012-10-17",
        "Statement": [
            {
                "Sid": "GetEcrAuthorizationToken",
                "Effect": "Allow",
                "Action": "ecr:GetAuthorizationToken",
                "Resource": "*",
            },
            {
                "Sid": "PullRequestedRepository",
                "Effect": "Allow",
                "Action": [
                    "ecr:BatchCheckLayerAvailability",
                    "ecr:BatchGetImage",
                    "ecr:GetDownloadUrlForLayer",
                ],
                "Resource": repository_arn,
            },
        ],
    }
    assumed = boto3.client("sts", region_name=region).assume_role(
        RoleArn=role_arn,
        RoleSessionName=session_name[:64],
        DurationSeconds=900,
        Policy=json.dumps(policy),
    )
    creds = assumed["Credentials"]

    auth = boto3.client(
        "ecr",
        region_name=region,
        aws_access_key_id=creds["AccessKeyId"],
        aws_secret_access_key=creds["SecretAccessKey"],
        aws_session_token=creds["SessionToken"],
    ).get_authorization_token(registryIds=[account_id])["authorizationData"][0]
    
    username, password = base64.b64decode(auth["authorizationToken"]).decode().split(":", 1)
    expires = auth["expiresAt"]
   
    return {
        "username": username,
        "password": password,
        "registry": auth["proxyEndpoint"],
        "expiresAt": expires.isoformat() if hasattr(expires, "isoformat") else str(expires),
    }
