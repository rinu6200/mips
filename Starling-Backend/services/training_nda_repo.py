import boto3
from botocore.exceptions import ClientError
from datetime import datetime, timezone
from typing import Dict, Any, Optional
from config.settings import settings
from utils.logger import logger

ONLINE_TRAINING_NDA_PK = "CONFIG#ONLINE_TRAINING_NDA"
DEFAULT_TRAINING_NDA_VERSION = "November 3, 2026"


class NDAVersionExistsError(Exception):
    """Raised when attempting to overwrite an already-published NDA version."""

DEFAULT_TRAINING_NDA_HTML = """
<div class="nda-document space-y-4 text-sm text-neutral-800 dark:text-neutral-200 leading-relaxed">
  <h2 class="text-lg font-bold text-center mb-4">NON-DISCLOSURE AGREEMENT</h2>

  <p><strong>1. PURPOSE.</strong><br/>
  This Agreement governs the Parties' disclosure and receipt of Confidential Information in connection with the evaluation, support and/or execution of a business relationship between the Parties (&ldquo;Purpose&rdquo;). &ldquo;Affiliate(s)&rdquo; means any entity that directly or indirectly Controls, is Controlled by, or is under common Control with another entity. &ldquo;Control&rdquo; means direct or indirect control of more than fifty percent (50%) of the voting power or governing authority of an entity.</p>

  <p><strong>2. CONFIDENTIAL INFORMATION.</strong><br/>
  &ldquo;Confidential Information&rdquo; means any information, in whatever form or medium, that is disclosed by a Party or its Affiliates (&ldquo;Discloser&rdquo;) to the other Party or its Affiliates (&ldquo;Recipient&rdquo;) under this Agreement and that:<br/>
  (a) is marked or identified as confidential or proprietary at the time of disclosure; or<br/>
  (b) by its nature or the circumstances of its disclosure, should reasonably be understood to be confidential or proprietary.<br/>
  Confidential Information includes, without limitation, technical data, trade secrets, know-how, software, business and marketing plans, financial information, customer and supplier lists, and the existence and terms of this Agreement.</p>

  <p><strong>3. EXCLUSIONS FROM CONFIDENTIALITY.</strong><br/>
  Confidential Information does not include information that:<br/>
  (a) is or becomes known to the Recipient without confidentiality obligations from a source other than the Discloser who had the right to disclose it;<br/>
  (b) is or becomes a matter of public knowledge through no fault of the Recipient; or<br/>
  (c) is independently developed by the Recipient without use of or reference to Confidential Information.</p>

  <p><strong>4. CONFIDENTIALITY PERIOD.</strong><br/>
  A Recipient's duty to protect a Discloser's Confidential Information will continue for ten (10) years from the date of disclosure (&ldquo;Confidentiality Period&rdquo;).</p>

  <p><strong>5. USE AND STANDARD OF CARE.</strong><br/>
  During the Confidentiality Period, the Recipient agrees to:<br/>
  (a) restrict its use of the Discloser's Confidential Information solely to the Purpose;<br/>
  (b) protect the Discloser's Confidential Information using the same degree of care that the Recipient uses to protect its own confidential information from unauthorized use, dissemination, or publication, but in no event less than a reasonable degree of care;<br/>
  (c) limit disclosure of the Discloser's Confidential Information to its and its Affiliates' employees, directors, and contractors; any reseller that resells GF's or its Affiliate's products to the Company or its Affiliates, and such reseller's Affiliates, employees, and directors; and any other persons authorized in writing by the Discloser (collectively, &ldquo;Representatives&rdquo;), in each case who have a need to know and are bound by a written confidentiality agreement with terms that protect the Discloser's Confidential Information at least as restrictively as this Agreement;<br/>
  (d) not reverse engineer, disassemble, decompile or otherwise attempt to derive the composition, structure, or know-how of any product, prototype, software, or other intangible or tangible material embodying Discloser's Confidential Information, except to benefit the Discloser;<br/>
  (e) except as authorized under this Agreement, not disclose any of the Discloser's Confidential Information to any third party without the Discloser's prior written consent; and<br/>
  (f) to the extent required by law, regulation, subpoena, or valid court or governmental order, disclose Confidential Information, provided that, to the extent permitted by law, the Recipient gives the Discloser prompt written notice and reasonably cooperates with the Discloser to limit the scope of the disclosure.</p>

  <p><strong>6. OWNERSHIP AND RIGHTS; NO WARRANTY.</strong><br/>
  All Confidential Information remains the property of the Discloser. Nothing in this Agreement grants the Recipient any license or other rights under the Discloser's intellectual property, or any right to use the Discloser's names, logos, or other proprietary designations without the Discloser's prior written consent. Each Discloser will disclose only information that it has the right to possess and disclose. All information is provided &ldquo;as is&rdquo; without any warranties.</p>

  <p><strong>7. RETURN OF CONFIDENTIAL INFORMATION.</strong><br/>
  Within thirty (30) days after a Discloser's written request, a Recipient will return, destroy, or erase all Confidential Information it holds, except that the Recipient may retain copies of Confidential Information:<br/>
  (a) to meet legal and regulatory obligations;<br/>
  (b) that are securely stored in archival or backup systems; and<br/>
  (c) one copy to the extent necessary to satisfy records retention requirements applicable to its business.<br/>
  The Recipient will not use any retained Confidential Information and will continue to protect it in accordance with this Agreement.</p>

  <p><strong>8. TERM AND TERMINATION.</strong><br/>
  The term of this Agreement will begin on the Effective Date and continue through the Expiration Date. Either Party may terminate this Agreement upon thirty (30) days' prior written notice to the other Party. Sections 4 through 11 will survive the expiration or termination of this Agreement.</p>

  <p><strong>9. CHOICE OF LAW AND VENUE.</strong><br/>
  This Agreement will be governed by the laws of the State of New York, without regard to its conflict-of-law principles. Any dispute between the Parties arising out of or in connection with this Agreement will be brought exclusively before a United States District Court in the State of New York or, if that court lacks jurisdiction, before a New York state court.</p>

  <p class="italic text-neutral-500 font-semibold">[[OR - for parties located in China, Hong Kong, Macau]]</p>

  <p><strong>9. CHOICE OF LAW AND FORUM.</strong><br/>
  This Agreement, to include this arbitration clause, will be governed by the laws of Singapore without regard to any rule or law that would prevent the application of Singapore law. The Parties agree that all actions or proceedings arising out of or in connection with this Agreement will be referred to and finally resolved by arbitration administered by the Hong Kong International Arbitration Centre (HKIAC) under the HKIAC Administered Arbitration Rules in force when the notice of arbitration is submitted. The seat of the arbitration will be Hong Kong. The arbitration proceedings will be conducted in the English language.</p>

  <p><strong>10. EXPORT CONTROL.</strong><br/>
  Each Party will comply with all applicable export laws in connection with any information disclosed hereunder or with its performance under this Agreement, including, without limitation, the U.S. Export Administration Regulations (&ldquo;EAR&rdquo;), the European Union Dual-Use Regulation, and applicable trade laws, regulations, and sanctions.</p>

  <p><strong>11. GENERAL.</strong><br/>
  Neither Party may assign or transfer its rights or obligations under this Agreement without the prior written consent of the other Party. Any attempt to assign or transfer without such consent is void. This Agreement is binding upon and inures to the benefit of the Parties and their respective successors and permitted assigns. Each Party will remain responsible for compliance with this Agreement by its Affiliates, its and their Representatives, and other persons authorized by the Discloser to receive Confidential Information.<br/>
  If any provision of this Agreement is held to be invalid, illegal, or unenforceable, the validity, legality, and enforceability of the remaining provisions will not be affected or impaired. Failure or delay in enforcing any provision will not constitute a waiver or preclude enforcement on any other occasion. No agency, partnership or exclusive relationship is created by this Agreement.<br/>
  This Agreement may be executed or accepted electronically and in multiple counterparts, each of which will constitute a signed original and all of which together will constitute one instrument. Any electronic record or image of this Agreement or any writing referenced in it will be valid and acceptable as an original. Electronic acceptance of this Agreement, including acceptance through a click-through process, will have the same legal effect as a handwritten signature.<br/>
  Any modification of this Agreement must be in writing and signed or electronically accepted by authorized representatives of both Parties. This Agreement embodies the entire understanding between the Parties pertaining to the Purpose.</p>

  <div class="border-t border-border pt-4 mt-6">
    <h3 class="font-bold mb-2">ELECTRONIC ACCEPTANCE</h3>
    <p>By clicking &ldquo;Accept,&rdquo; the individual completing the acceptance process:<br/>
    (a) confirms that they have reviewed and accept the terms of this Agreement;<br/>
    (b) represents and warrants that they have full authority to execute and accept this Agreement on behalf of, and legally bind, the Company identified below; and<br/>
    (c) acknowledges that their electronic acceptance constitutes the Company's signature to this Agreement and is intended to be legally binding.</p>
  </div>
</div>
"""


class TrainingNDARepo:
    def __init__(self):
        region = settings.AWS_REGION
        table_name = settings.DYNAMODB_ADMIN_ASSIGNMENTS_TABLE

        if not region:
            raise ValueError("AWS_REGION is not configured")
        if not table_name:
            raise ValueError("DYNAMODB_ADMIN_ASSIGNMENTS_TABLE is not configured")

        kwargs = {"region_name": region}
        if settings.AWS_ACCESS_KEY_ID and settings.AWS_SECRET_ACCESS_KEY:
            kwargs["aws_access_key_id"] = settings.AWS_ACCESS_KEY_ID
            kwargs["aws_secret_access_key"] = settings.AWS_SECRET_ACCESS_KEY

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)

    def get_latest_agreement(self) -> Dict[str, Any]:
        """Fetches the latest version of the Online Training NDA. Falls back to default if not found."""
        try:
            response = self.table.get_item(
                Key={
                    "pk": ONLINE_TRAINING_NDA_PK,
                    "sk": "LATEST",
                }
            )
            item = response.get("Item")
            if item:
                return {
                    "content": item.get("content"),
                    "version": item.get("version"),
                    "updatedAt": item.get("updatedAt"),
                }
        except Exception as e:
            logger.warning(f"Error fetching latest online training NDA: {e}")

        return self.get_default_agreement()

    def get_agreement_by_version(self, version: str) -> Optional[Dict[str, Any]]:
        """Fetches a specific version of the Online Training NDA.

        Returns None if an explicitly requested historical version does not exist,
        and propagates DynamoDB errors so callers never silently display the wrong
        legal agreement text.
        """
        if version == DEFAULT_TRAINING_NDA_VERSION:
            return self.get_default_agreement()

        try:
            response = self.table.get_item(
                Key={
                    "pk": ONLINE_TRAINING_NDA_PK,
                    "sk": f"VERSION#{version}",
                }
            )
            item = response.get("Item")
            if not item:
                logger.warning(f"[training_nda_repo] [get_agreement_by_version] version='{version}' not found")
                return None
            return {
                "content": item.get("content"),
                "version": item.get("version"),
                "updatedAt": item.get("updatedAt"),
            }
        except Exception as e:
            logger.error(f"[training_nda_repo] [get_agreement_by_version] error fetching version='{version}': {e}")
            raise

    def version_exists(self, version: str) -> bool:
        """Return True if version matches the default, LATEST, or a stored historical version."""
        cleaned = (version or "").strip()
        if not cleaned:
            return False
        if cleaned == DEFAULT_TRAINING_NDA_VERSION:
            return True
        try:
            latest_item = self.table.get_item(
                Key={"pk": ONLINE_TRAINING_NDA_PK, "sk": "LATEST"}
            ).get("Item")
            if latest_item and latest_item.get("version") == cleaned:
                return True
            ver_item = self.table.get_item(
                Key={"pk": ONLINE_TRAINING_NDA_PK, "sk": f"VERSION#{cleaned}"}
            ).get("Item")
            return bool(ver_item)
        except Exception as e:
            logger.warning(f"Error validating online training NDA version '{cleaned}': {e}")
            return False

    def save_agreement(self, content: str, version: str) -> None:
        """Saves a new immutable Online Training NDA version and updates LATEST."""
        if version == DEFAULT_TRAINING_NDA_VERSION:
            raise NDAVersionExistsError(
                f"Online Training NDA version '{version}' is reserved as the initial default version. "
                "Please choose a new version date."
            )

        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

        # Save immutable historical version (refuse overwriting an already-published version)
        try:
            self.table.put_item(
                Item={
                    "pk": ONLINE_TRAINING_NDA_PK,
                    "sk": f"VERSION#{version}",
                    "content": content,
                    "version": version,
                    "updatedAt": now_iso,
                },
                ConditionExpression="attribute_not_exists(sk)",
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                logger.warning(
                    f"[training_nda_repo] [save_agreement] version already exists version='{version}'"
                )
                raise NDAVersionExistsError(
                    f"Online Training NDA version '{version}' already exists. "
                    "Please choose a different version date so historical acceptances remain immutable."
                ) from exc
            raise

        # Update LATEST pointer
        self.table.put_item(
            Item={
                "pk": ONLINE_TRAINING_NDA_PK,
                "sk": "LATEST",
                "content": content,
                "version": version,
                "updatedAt": now_iso,
            }
        )
        logger.info(
            f"[training_nda_repo] [save_agreement] ✓ saved version='{version}' "
            f"and updated LATEST in table={self.table.name}"
        )

    def get_default_agreement(self) -> Dict[str, Any]:
        """Returns the hardcoded initial version of the Online Training NDA."""
        return {
            "version": DEFAULT_TRAINING_NDA_VERSION,
            "content": DEFAULT_TRAINING_NDA_HTML,
            "updatedAt": "2026-11-03T12:00:00Z",
        }


_repo_instance: Optional[TrainingNDARepo] = None


def get_training_nda_repo() -> TrainingNDARepo:
    global _repo_instance
    if _repo_instance is None:
        _repo_instance = TrainingNDARepo()
    return _repo_instance

