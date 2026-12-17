"""
Inbound Email SQS Poller Service for Starling-Backend.

Polls the configured SQS queue (INBOUND_EMAIL_SQS_QUEUE_URL) for SES inbound email notifications,
processes each message using InboundEmailService, and deletes successfully handled messages from SQS.
Runs as an async background task inside FastAPI (Option A).
"""

from __future__ import annotations

import asyncio
import os
from typing import Any, Dict, Optional

import boto3
from config.settings import settings
from services.inbound_email_service import InboundEmailService
from utils.logger import logger


class InboundEmailPoller:
    """Async poller worker for SQS inbound email reply notifications."""

    def __init__(
        self,
        queue_url: Optional[str] = None,
        inbound_service: Optional[InboundEmailService] = None,
        sqs_client: Any = None,
    ):
        self.queue_url = queue_url or settings.get_inbound_email_sqs_url()
        self.inbound_service = inbound_service or InboundEmailService()
        self._running = False
        self._task: Optional[asyncio.Task] = None

        if sqs_client:
            self.sqs_client = sqs_client
        else:
            region = os.environ.get("AWS_REGION", "us-west-2")
            access_key = os.environ.get("AWS_ACCESS_KEY_ID")
            secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")
            kwargs: Dict[str, Any] = {"region_name": region}
            if access_key and secret_key:
                kwargs["aws_access_key_id"] = access_key
                kwargs["aws_secret_access_key"] = secret_key
            self.sqs_client = boto3.client("sqs", **kwargs)

    async def start(self) -> None:
        """Start the background SQS polling loop task."""
        if not self.queue_url:
            logger.info("INBOUND_EMAIL_SQS_QUEUE_URL is not set. Inbound email SQS poller will NOT start.")
            return

        if self._running:
            logger.warning("Inbound email SQS poller is already running.")
            return

        self._running = True
        self._task = asyncio.create_task(self._poll_loop())
        logger.info(f"Started Inbound Email SQS Poller background task for queue: {self.queue_url}")

    async def stop(self) -> None:
        """Stop the background SQS polling loop task gracefully."""
        if not self._running:
            return

        logger.info("Stopping Inbound Email SQS Poller...")
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        logger.info("Inbound Email SQS Poller stopped cleanly.")

    async def _poll_loop(self) -> None:
        """Continuous polling loop executing long-poll calls against SQS."""
        loop = asyncio.get_running_loop()

        while self._running:
            try:
                # Execute blocking SQS receive_message in thread pool to avoid blocking asyncio loop
                response = await loop.run_in_executor(
                    None,
                    lambda: self.sqs_client.receive_message(
                        QueueUrl=self.queue_url,
                        MaxNumberOfMessages=5,
                        WaitTimeSeconds=10,
                        VisibilityTimeout=60,
                    ),
                )

                messages = response.get("Messages", [])
                if not messages:
                    await asyncio.sleep(1)
                    continue

                for msg in messages:
                    if not self._running:
                        break

                    body = msg.get("Body", "")
                    receipt_handle = msg.get("ReceiptHandle")
                    message_id = msg.get("MessageId")
                    logger.info("[INBOUND][SQS] Message received. message_id=%s", message_id)

                    try:
                        handled = await self.inbound_service.process_sqs_message(body)
                        if handled and receipt_handle:
                            # Delete message from queue
                            await loop.run_in_executor(
                                None,
                                lambda rh=receipt_handle: self.sqs_client.delete_message(
                                    QueueUrl=self.queue_url,
                                    ReceiptHandle=rh,
                                ),
                            )
                            logger.info("[INBOUND][SQS] Handled message deleted. message_id=%s", message_id)
                        else:
                            logger.warning("[INBOUND][SQS] Message retained. message_id=%s handled=%s has_receipt=%s",
                                           message_id, handled, bool(receipt_handle))
                    except Exception as msg_err:
                        logger.error("[INBOUND][SQS] Message handling failed; retaining for redelivery. message_id=%s error_type=%s",
                                     message_id, type(msg_err).__name__)

            except asyncio.CancelledError:
                break
            except Exception as ex:
                logger.error("[INBOUND][SQS] Poll failed. error_type=%s", type(ex).__name__)
                await asyncio.sleep(5)


# Global poller instance singleton
_global_poller: Optional[InboundEmailPoller] = None


def get_inbound_email_poller() -> InboundEmailPoller:
    global _global_poller
    if _global_poller is None:
        _global_poller = InboundEmailPoller()
    return _global_poller
