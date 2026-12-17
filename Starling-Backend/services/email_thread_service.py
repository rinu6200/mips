import os
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key, Attr
from botocore.exceptions import ClientError

from utils.logger import logger

class EmailThreadService:

    def __init__(self):
        self.table_name = os.getenv("DYNAMODB_EMAIL_THREAD_TABLE")
        self.aws_region = os.getenv("AWS_REGION")

        self.dynamodb = boto3.resource(
            "dynamodb",
            region_name=self.aws_region,
            aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
            aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"),
        )

        self.table = self.dynamodb.Table(self.table_name)

        logger.info(
            "[THREAD_INIT] table=%s region=%s",
            self.table_name,
            self.aws_region,
        )

    def get_last_message_id(
        self,
        ticket_key: str,
        recipient_email: str,
    ):
        try:
            response = self.table.get_item(
                Key={
                    "ticket_key": ticket_key,
                    "recipient_email": recipient_email.lower(),
                }
            )

            item = response.get("Item")

            if not item:
                return None

            return item.get("last_message_id")

        except Exception as ex:
            logger.error(
                f"Failed to fetch thread record "
                f"ticket={ticket_key}, email={recipient_email}: {ex}"
            )
            return None

    def save_last_message_id(
        self,
        ticket_key: str,
        recipient_email: str,
        message_id: str,
    ):
        normalized_id = message_id.strip("<>").strip()
        logger.debug(f"[THREAD_SAVE] Processing save request. ticket={ticket_key} email={recipient_email} raw_msg_id={message_id} normalized_msg_id={normalized_id}")
        try:
            self.table.put_item(
                Item={
                    "ticket_key": ticket_key,
                    "recipient_email": recipient_email.lower(),
                    "last_message_id": normalized_id,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            logger.info(f"[THREAD_SAVE] Successfully saved thread record. ticket={ticket_key} email={recipient_email} msg_id={normalized_id}")
        except Exception as ex:
            logger.error(
                "Failed to save thread record ticket=%s email=%s msg_id=%s: %s",
                ticket_key, recipient_email, normalized_id, ex,
            )

    def was_email_recipient(self, ticket_key: str, sender_email: str) -> bool:
        """Return True if sender_email has a thread record for ticket_key,
        meaning they were sent an outbound email about this ticket.
        Raises on DynamoDB failure so the caller can retry."""
        try:
            response = self.table.get_item(
                Key={
                    "ticket_key": ticket_key,
                    "recipient_email": sender_email.lower().strip(),
                }
            )
            return response.get("Item") is not None
        except Exception as ex:
            logger.error(
                "[THREAD_AUTHZ] get_item failed ticket=%s email=%s: %s",
                ticket_key,
                sender_email,
                ex,
            )
            raise

    def get_thread_by_message_id(self, message_id: str):
        if not message_id:
            logger.debug("[THREAD_LOOKUP] Empty message_id provided")
            return None

        normalized_id = message_id.strip()
        if not normalized_id:
            logger.debug("[THREAD_LOOKUP] Message ID is only whitespace")
            return None

        logger.debug(f"[THREAD_LOOKUP] Starting lookup. raw_msg_id={message_id} normalized_msg_id={normalized_id}")

        # Try GSI first
        try:
            response = self.table.query(
                IndexName="MessageIdIndex",
                KeyConditionExpression=Key("last_message_id").eq(normalized_id),
                Limit=1,
            )
            items = response.get("Items", [])
            if items:
                logger.info(f"[THREAD_LOOKUP] Found via GSI. msg_id={normalized_id} ticket={items[0].get('ticket_key')} email={items[0].get('recipient_email')}")
                return items[0]
            logger.debug(f"[THREAD_LOOKUP] GSI query returned no items. msg_id={normalized_id}")

        except ClientError as ce:
            error_code = ce.response.get("Error", {}).get("Code")
            if error_code in ("ResourceNotFoundException", "ValidationException"):
                logger.warning(f"[THREAD_LOOKUP] MessageIdIndex GSI not available (error_code={error_code}), falling back to table scan. msg_id={normalized_id}")
            else:
                logger.error("[THREAD_LOOKUP] GSI query failed. table=%s message_id=%s error_code=%s",
                             self.table_name, normalized_id, error_code)
                raise

        except Exception as ex:
            logger.error("[THREAD_LOOKUP] GSI query failed. table=%s message_id=%s error_type=%s",
                         self.table_name, normalized_id, type(ex).__name__)
            raise

        # Fallback scan
        logger.debug(f"[THREAD_LOOKUP] Starting fallback scan. msg_id={normalized_id}")
        try:
            scan_kwargs = {"FilterExpression": Attr("last_message_id").eq(normalized_id)}
            scan_count = 0
            while True:
                response = self.table.scan(**scan_kwargs)
                items = response.get("Items", [])
                scan_count += 1
                logger.debug(f"[THREAD_LOOKUP] Scan attempt #{scan_count}. items_found={len(items)} msg_id={normalized_id}")
                if items:
                    logger.info(f"[THREAD_LOOKUP] Found via fallback scan. msg_id={normalized_id} ticket={items[0].get('ticket_key')} email={items[0].get('recipient_email')}")
                    return items[0]
                last_key = response.get("LastEvaluatedKey")
                if not last_key:
                    logger.debug(f"[THREAD_LOOKUP] Fallback scan complete (no more pages). msg_id={normalized_id}")
                    break
                scan_kwargs["ExclusiveStartKey"] = last_key
        except Exception as ex:
            logger.error("[THREAD_LOOKUP] Fallback scan failed. table=%s message_id=%s error_type=%s",
                         self.table_name, normalized_id, type(ex).__name__)
            raise

        logger.warning(f"[THREAD_LOOKUP] No thread record found. msg_id={normalized_id}")
        return None