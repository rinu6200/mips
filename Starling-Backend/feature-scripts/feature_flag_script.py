import argparse
import sys
import logging
import re
from typing import Any, Dict

from services.feature_flag_service import FeatureFlagService

# Constants
from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env.local")

STATUS_MAP = {
    "enable": 1,
    "disable": 0
}

# Service Initialization

service = FeatureFlagService()

# Logging Setup

logger = logging.getLogger(__name__)

def setup_logger(verbose: bool = False) -> None:
    """
    Configure application logging.

    Args:
        verbose (bool): If True, enables DEBUG level logging.
    """
    level = logging.DEBUG if verbose else logging.INFO

    logging.basicConfig(
        level=level,
        format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    )


# Confirmation Utility

def confirm_action(feature: str, env: str, status: str, operation: str) -> None:
    try:
        confirmation = input(
            f"\nAre you sure you want to {status} feature "
            f"'{feature}' in '{env}' environment using '{operation}' operation? "
            f"[y/N]: "
        ).strip().lower()
    except EOFError:
        logger.error("No input stream available. Aborting.")
        sys.exit(1)

    if confirmation not in {"y", "yes"}:
        logger.info("Operation cancelled by user.")
        sys.exit(0)


# Normalization Utilities

def normalize_env(env: str) -> str:
    """
    Normalize environment input to canonical form.

    Args:
        env (str): Environment value (e.g., 'prod', 'Dev')

    Returns:
        str: Normalized environment name.
    """
    if not env:
        raise ValueError("Environment cannot be empty")

    env = env.strip().lower()

    allowed_envs = {"development", "staging", "production"}

    if env not in allowed_envs:
        raise ValueError(
            f"Invalid env '{env}'. Allowed values are: production, development, staging"
        )

    return env

def normalize_feature_key(value: str) -> str:
    """
    Normalize feature flag key for consistent storage/lookup.

    Rules:
    - trims whitespace
    - converts snake/kebab/space to underscore
    - converts to uppercase

    Args:
        value (str): Raw feature name.

    Returns:
        str: Normalized feature key.
    """
    if not value:
        raise ValueError("Feature name cannot be empty")

    value = value.strip()
    value = re.sub(r"[_\-\s]+", "_", value)
    return value.upper()

# Validation Layer

def validate_args(args: argparse.Namespace) -> None:
    """
    Validate CLI arguments before execution.

    Ensures:
    - either insert or update is provided (not both)
    - feature is provided
    - env is valid
    - status is valid

    Args:
        args (Namespace): Parsed CLI arguments

    Raises:
        ValueError: If validation fails
    """
    logger.debug("Validating CLI arguments...")

    if not args.insert and not args.update:
        raise ValueError("You must provide either --insert or --update")

    if args.insert and args.update:
        raise ValueError("Only one of --insert or --update is allowed")

    if not args.feature:
        raise ValueError("Missing required argument: --feature")

    args.env = normalize_env(args.env)

    args.status = args.status.strip().lower()

    if args.status not in STATUS_MAP:
        raise ValueError("Status must be 'enable' or 'disable'")

    logger.debug("Argument validation successful")

# Core Execution Logic

def execute(args: argparse.Namespace) -> Dict[str, Any]:
    """
    Execute feature flag operation (insert or update).

    Handles:
    - normalization
    - service interaction
    - fallback logic for update -> create

    Args:
        args (Namespace): CLI arguments

    Returns:
        dict: Service response
    """
    env = args.env
    feature = normalize_feature_key(args.feature)
    status = STATUS_MAP[args.status]

    operation = "insert" if args.insert else "update"

    # Confirmation prompt
    confirm_action(
        feature=feature,
        env=env,
        status=args.status,
        operation=operation
    )

    logger.info(
        "Operation started | feature=%s env=%s status=%s",
        feature,
        env,
        args.status
    )

    try:
        # INSERT FLOW
        if args.insert:
            logger.debug("Executing create_flag()")

            result = service.create_flag(
                feature=feature,
                env=env,
                status=status
            )

            logger.info(
                "INSERT SUCCESSFUL | feature=%s env=%s status=%s",
                feature,
                env,
                args.status
            )

            logger.debug("Response: %s", result)

            return result

        # UPDATE FLOW
        if args.update:
            logger.debug("Executing update_flag()")

            result = service.update_flag(
                feature=feature,
                env=env,
                status=status
            )

            logger.info(
                "UPDATE SUCCESSFUL | feature=%s env=%s status=%s",
                feature,
                env,
                args.status
            )

            logger.debug("Response: %s", result)

            return result

        raise ValueError("Invalid operation requested")

    except Exception as e:
        logger.error(
            "Operation failed | feature=%s env=%s error=%s",
            feature,
            env,
            str(e)
        )

        raise


# CLI Entrypoint

def build_parser() -> argparse.ArgumentParser:
    """
    Build CLI argument parser.

    Returns:
        ArgumentParser: Configured parser
    """
    parser = argparse.ArgumentParser(
        description="Feature Flag CLI Tool"
    )

    parser.add_argument("--insert", action="store_true", help="Insert new feature flag")
    parser.add_argument("--update", action="store_true", help="Update existing feature flag")

    parser.add_argument("--feature", type=str, required=True, help="Feature name")
    parser.add_argument("--env", type=str, required=True, help="Environment (dev/production/staging)")
    parser.add_argument("--status", type=str, required=True, help="enable or disable")

    parser.add_argument("--verbose", action="store_true", help="Enable debug logs")
    parser.add_argument("--yes", action="store_true", help="Skip confirmation prompt")

    return parser

def main() -> None:
    """
    CLI entrypoint.

    Flow:
    1. Parse arguments
    2. Setup logging
    3. Validate input
    4. Execute operation
    5. Handle errors gracefully
    """
    parser = build_parser()
    args = parser.parse_args()

    setup_logger(args.verbose)

    try:
        validate_args(args)
        execute(args)

        sys.exit(0)   # 🔥 ADD THIS

    except Exception as e:
        logger.error(
            "Execution failed: %s",
            str(e),
            exc_info=args.verbose
        )
        sys.exit(1)

if __name__ == "__main__":
    main()