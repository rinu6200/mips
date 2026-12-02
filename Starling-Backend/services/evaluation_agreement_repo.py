import os
import boto3
from datetime import datetime, timezone
from typing import Dict, Any, Optional
from utils.logger import logger

DEFAULT_AGREEMENT_HTML = """<p style="text-align: center; font-weight: bold;">MIPS HOLDING, INC.</p>
<p style="text-align: center; font-weight: bold; margin-bottom: 16px;">ASIP PROGRAMMER AND METAWARE SOFTWARE EVALUATION AGREEMENT</p>
<p>This Agreement grants a right to use the ASIP Programmer and Metaware software ("Evaluation Software") during an Evaluation Period for the sole purpose of determining whether to purchase from MIPS a license to the Evaluation Software (the "Permitted Purpose").</p>
<p>When presented as a click-through agreement and by clicking on an "Accept" button, by downloading, installing or using any Evaluation Software, or by signing this Agreement, you consent to the terms and conditions of this Agreement on behalf of yourself as Licensee and, if you use the Evaluation Software as an employee of or for the benefit of your company, you represent that you have the power and authority to accept this Agreement on behalf of your company, and such company instead will be the Licensee under this Agreement. If you do not agree to the terms and conditions of this Agreement or if you do not have the power and authority to accept the terms and conditions of this Agreement on behalf of your company, you may not download, install or use the Evaluation Software product. The terms of this Agreement take precedence over any conflicting terms in any click wrap or similar license presented during installation of the Evaluation Software.</p>
<p>The Effective Date of this Agreement is the date that you first download, install or use the Evaluation Software.</p>
<p style="font-weight: bold; margin-top: 16px;">1 Licenses to Evaluation Software.</p>
<p>MIPS hereby grants to Licensee a limited, nonexclusive, nontransferable, royalty-free license to use, without the right to sublicense, the Evaluation Software only for the Permitted Purpose and no other purpose, in the formats, during an Evaluation Period beginning on the Effective Date and ending at MIPS' discretion, and on the Host Machine(s) specified to MIPS, subject to the following terms and conditions:</p>
<p style="padding-left: 16px;">A. Licensee may not or engage or permit any third party to (i) decompile, disassemble, reverse engineer or attempt to reconstruct, identify or discover any source code, or underlying ideas, techniques or algorithms of the Evaluation Software by any means whatsoever, disclose any of the foregoing or train any artificial intelligence or machine learning model thereon; (iii) distribute, lease, lend, use for timesharing, service bureau, and/or application service provider purposes the Evaluation Software; (iv) use the Evaluation Software for the benefit of any third party; (v) except as otherwise permitted hereunder, copy, modify, incorporate into or with other software or other technology, or create a derivative work of any part of the Evaluation Software; (vi) disclose the results of any benchmarking of or using the Evaluation Software; (vii) use the Evaluation Software to develop or enhance any product that competes with a MIPS product.</p>
<p style="padding-left: 16px;">B. If you breach the foregoing limited license, then you shall pay to MIPS a license fee amount equal to MIPS's perpetual list price plus maintenance for the commercial version of the Evaluation Software. Licensee agree that damages for such a breach would be difficult to assess, and such amount represents a reasonable assessment of the potential damage to MIPS. Licensee recognize and agree that this amount is a reasonable, liquidated amount and not a penalty.</p>
<p style="padding-left: 16px;">C. The Evaluation Software is the confidential information of MIPS ("MIPS CI"). Licensee will (i) protect MIPS CI from unauthorized dissemination with no less care than Licensee takes with its like information; (ii) not disclose to third parties MIPS CI without MIPS' prior written consent, except in response to a lawful order of a court of competent jurisdiction or other governmental body, provided that Licensee have given MIPS adequate notice to intervene. To the extent that Licensee wishes to disclose to MIPS information that it considers confidential, Licensee may do so after entering into a separate non-disclosure agreement with MIPS.</p>
<p style="font-weight: bold; margin-top: 16px;">2 Ownership and Sufficiency.</p>
<p>As between MIPS and Licensee, MIPS and its licensors owns all right, title and interest in and to the Evaluation Software, including all intellectual property rights embodied therein. Licensee has no rights thereto except as expressly set forth herein. No implied licenses arise from this Agreement.</p>
<p style="font-weight: bold; margin-top: 16px;">3 No Warranty; Disclaimer.</p>
<p>THE EVALUATION SOFTWARE ARE PROVIDED "AS IS". NEITHER MIPS NOR ANY OF ITS AFFILIATES PROVIDES ANY WARRANTY, EXPRESS, IMPLIED, STATUTORY OR OTHERWISE, REGARDING THE EVALUATION SOFTWARE, INCLUDING WITHOUT LIMITATION REGARDING THEIR ACCURACY OR COMPLETENESS, AND SPECIFICALLY DISCLAIMS ANY IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, NONINFRINGEMENT, AND THOSE ARISING FROM A COURSE OF DEALING OR USAGE OF TRADE.</p>
<p style="font-weight: bold; margin-top: 16px;">4 Limitation of Liability.</p>
<p>UNDER NO CIRCUMSTANCES WILL MIPS BE LIABLE TO YOU FOR ANY DIRECT, INDIRECT, SPECIAL, INCIDENTAL OR CONSEQUENTIAL DAMAGES ARISING IN ANY WAY OUT OF THIS AGREEMENT OR THE USE OF THE EVALUATION SOFTWARE, HOWEVER CAUSED, WHETHER ARISING UNDER A THEORY OF CONTRACT, TORT (INCLUDING NEGLIGENCE OR OTHERWISE), INCLUDING, WITHOUT LIMITATION, DAMAGES FOR LOST PROFITS, LOSS OF DATA, OR COSTS OF PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES, AND NOTWITHSTANDING THE FAILURE OF ESSENTIAL PURPOSE OF ANY REMEDIES SET FORTH HEREIN.</p>
<p style="font-weight: bold; margin-top: 16px;">5 Termination; Return Of Core Materials Effect.</p>
<p>Either party may terminate this Agreement immediately by written notice to the other party. Upon expiration or termination of this Agreement, Licensee shall immediately cease all use of the Evaluation Software and, at MIPS' option, either destroy or return to MIPS all tangible copies of the Evaluation Software and delete all electronic copies of the Evaluation Software from your systems. At MIPS' request, Licensee shall provide MIPS with written notice of your return or destruction of the Evaluation Software, signed by an officer or owner of Licensee. Sections 1A-C, 2-6 and 8 will survive termination or expiration of this Agreement.</p>
<p style="font-weight: bold; margin-top: 16px;">6 Export.</p>
<p>Technologies licensed under this Agreement are subject to the export control laws and regulations of the United States, including but not limited to the Export Administration Regulations ("EAR"), and sanctions regulations of the U.S. Department of Treasury, Office of Foreign Asset Controls. Licensee shall comply with these laws and regulations. Without limiting the foregoing, if any technology, governed by this Agreement, or the direct product thereof (each is a "Controlled Product"), is subject to national security controls identified on the Commerce Control List (the "Controlled Products"), Licensee will not, without a U.S. Bureau of Industry and Security license or license exception, export, re-export, or transfer a Controlled Product, either directly or indirectly, to any national of any country identified in Country Groups D:1, E:1 or E:2 as defined in the EARs. In addition, goods, software and any technology subject to this agreement may not be exported, reexported, or transferred to (a) any person or entity listed on the "Entity List", "Denied Persons List" or the list of "Specifically Designated Nationals and Blocked Persons" as such lists are maintained by the U.S. Government, or (b) an end-user engaged in activities related to weapons of mass destruction. Such activities include but are not necessarily limited to activities related to: (i) the design, development, production, or use of nuclear materials, nuclear facilities, or nuclear weapons; (ii) the design, development, production, or use of missiles or support of missiles projects; and (iii) the design, development, production, or use of chemical or biological weapons.</p>
<p style="font-weight: bold; margin-top: 16px;">7 No Assignment.</p>
<p>Neither this Agreement, nor any rights or licenses granted to Licensee hereunder, may be assumed by any party, or assigned or otherwise transferred by Licensee, directly or indirectly, in whole or in part, whether by operation of law or otherwise, without MIPS' prior written consent. This Agreement terminates immediately on a Change of Control of Licensee, unless MIPS agrees in writing otherwise. A Change of Control for purposes of this Agreement is (i) any acquisition, dissolution, merger, consolidation, divestiture (including such by way of establishing a new company), or other business combination or reorganization of or affecting Licensee, and (ii) any change in control of fifty percent (50%) or more of the stock or other equity interest entitled to vote for the directors or equivalent body of Licensee, whether by way of forward merger, reverse triangular merger, reorganization or other business combination, in one or a series of transactions.</p>
<p style="font-weight: bold; margin-top: 16px;">8 General.</p>
<p>Licensee shall provide information as reasonably requested by MIPS to audit compliance with this Agreement. Licensee acknowledges that unauthorized disclosure or use of Evaluation Software may cause irreparable harm and significant injury to MIPS that may be difficult to ascertain. Accordingly, MIPS will have the right to seek immediate injunctive relief to enforce obligations under this Agreement in addition to any other rights and remedies it may have. This Agreement constitutes the entire agreement between the parties regarding the Evaluation Software and supersedes all prior or contemporaneous oral or written agreements concerning such Evaluation Software. This Agreement may not be amended except by a written agreement signed by authorized representatives of both parties. This Agreement will be governed by and construed in accordance with the laws of the State of New York, with effect of its law or rules concerning choice or conflicts of law. Application of the United Nations Convention on Contracts for the International Sale of Goods is disclaimed. The prevailing party in any litigation in connection with this Agreement shall be entitled to an award of reasonable attorneys' fees and costs. If, for any reason a court of competent jurisdiction finds any provision of this Agreement, or portion thereof, to be unenforceable, that provision of this Agreement will be enforced to the maximum extent permissible to effect the intent of the parties, and the remainder of this Agreement will continue in full force and effect. Any notice, report, approval or consent required or permitted hereunder shall be in writing and will be deemed to have been duly given if delivered personally, or mailed by first-class, registered or certified mail, postage prepaid to the respective addresses of the parties as set forth in this Agreement, or as otherwise expressly provided in this Agreement. If to MIPS, Attention: General Counsel. This Agreement may be executed in counterparts and will be effective when signed by both parties.</p>"""

class EvaluationAgreementRepo:
    def __init__(self):
        region = os.environ.get("AWS_REGION")
        table_name = os.environ.get("DYNAMODB_ADMIN_ASSIGNMENTS_TABLE", "starling-admin-assignments")
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        if not region:
            raise ValueError("AWS_REGION not set in environment")

        kwargs = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)

    def get_latest_agreement(self) -> Dict[str, Any]:
        """Fetches the latest version of the agreement. Fallbacks to default if not found."""
        try:
            response = self.table.get_item(
                Key={
                    "pk": "CONFIG#EVAL_AGREEMENT",
                    "sk": "LATEST"
                }
            )
            item = response.get("Item")
            if item:
                return {
                    "content": item.get("content"),
                    "version": item.get("version"),
                    "updatedAt": item.get("updatedAt")
                }
        except Exception as e:
            logger.warning(f"Error fetching latest evaluation agreement: {e}")
        
        return self.get_default_agreement()

    def get_agreement_by_version(self, version: str) -> Dict[str, Any]:
        """Fetches a specific version. Fallbacks to default if not found or if version matches default."""
        if version == "May 29, 2026":
            return self.get_default_agreement()
            
        try:
            response = self.table.get_item(
                Key={
                    "pk": "CONFIG#EVAL_AGREEMENT",
                    "sk": f"VERSION#{version}"
                }
            )
            item = response.get("Item")
            if item:
                return {
                    "content": item.get("content"),
                    "version": item.get("version"),
                    "updatedAt": item.get("updatedAt")
                }
        except Exception as e:
            logger.warning(f"Error fetching evaluation agreement version '{version}': {e}")
            
        return self.get_default_agreement()

    def save_agreement(self, content: str, version: str) -> None:
        """Saves a new agreement version and sets it as LATEST."""
        now_iso = datetime.now(timezone.utc).isoformat() + "Z"
        
        # Save historical version
        self.table.put_item(
            Item={
                "pk": "CONFIG#EVAL_AGREEMENT",
                "sk": f"VERSION#{version}",
                "content": content,
                "version": version,
                "updatedAt": now_iso
            }
        )
        
        # Update LATEST pointer
        self.table.put_item(
            Item={
                "pk": "CONFIG#EVAL_AGREEMENT",
                "sk": "LATEST",
                "content": content,
                "version": version,
                "updatedAt": now_iso
            }
        )

    def get_default_agreement(self) -> Dict[str, Any]:
        """Returns the hardcoded initial May 29, 2026 version of the agreement."""
        return {
            "version": "May 29, 2026",
            "content": DEFAULT_AGREEMENT_HTML,
            "updatedAt": "2026-05-29T12:00:00Z"
        }

_repo_instance: Optional[EvaluationAgreementRepo] = None

def get_evaluation_agreement_repo() -> EvaluationAgreementRepo:
    global _repo_instance
    if _repo_instance is None:
        _repo_instance = EvaluationAgreementRepo()
    return _repo_instance
