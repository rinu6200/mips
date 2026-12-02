import json
import re
import traceback
from typing import Any, Dict, Optional

from fastapi import HTTPException
from fastapi.responses import JSONResponse

from config.jira_mapping import is_jira_enabled
from config.settings import settings
from features.jira.helpers.adf_helper import _resolve_description_adf_field
from features.jira.helpers.helper import _ensure_requester_account_id
from features.jira.schemas import CreateGFEvalTicketRequest
from services.activity_logger import ActivityLogger
from utils.jira_client import get_jira_client
from utils.logger import logger

activity_logger = ActivityLogger()


async def _update_gf_eval(issue_key: str, target_customer_email: str, jira_client):
    logger.info(f"[gf_eval_service] [_update_gf_eval][{issue_key}] background task started reporter={target_customer_email}")
    try:
        from services import eval_license_automation
        logger.info(f"[gf_eval_service] [_update_gf_eval][{issue_key}] initiating reporter={target_customer_email}")
        auto_result = await eval_license_automation.run(
            issue_key=issue_key,
            reporter_email=target_customer_email,
            jira_client=jira_client,
            is_gf_eval=True
        )
        logger.info(f"[gf_eval_service] [_update_gf_eval][{issue_key}] completed result={auto_result}")

        # Once automation steps complete, verify essential steps succeeded before updating ticket
        generated_site_id = (auto_result or {}).get("site_id")
        steps = (auto_result or {}).get("steps", {})
        has_failed_step = any(
            isinstance(step_val, dict) and step_val.get("status") == "error"
            for step_val in steps.values()
        )

        site_id_field = settings.JIRA_SITEID_CUSTOM_FIELD
        if generated_site_id and site_id_field:
            if has_failed_step:
                logger.warning(
                    f"[gf_eval_service] [_update_gf_eval][{issue_key}] step errors, skipping Site ID update steps={steps}"
                )
            else:
                update_res = await jira_client.update_issue(issue_key, {site_id_field: generated_site_id})
                logger.info(f"[gf_eval_service] [_update_gf_eval][{issue_key}] Site ID updated to '{generated_site_id}' result={update_res}")
    except Exception as auto_err:
        logger.error(f"[gf_eval_service] [_update_gf_eval][{issue_key}] ✗ {auto_err}")


async def fetch_gf_eval_product_options(request_type_id: str):
    """
    Fetch options for a specific custom field or alias for a given request type.
    """
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "Ticketing service is unavailable for now."})

        target_field_id = settings.JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD or ""

        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        if "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        fields = fields_resp.get("requestTypeFields") or fields_resp.get("values") or (fields_resp if isinstance(fields_resp, list) else [])
        
        target_clean = target_field_id.lower().strip()
        target_num = target_clean.replace("customfield_", "")

        matched_field = next(
            (f for f in fields if str(f.get("fieldId", "")).lower().strip() in [target_clean, f"customfield_{target_num}", target_num]),
            None
        )

        if not matched_field:
            # Fallback match by field name or label
            matched_field = next(
                (f for f in fields if target_num in str(f.get("fieldId", "")).lower() or "gf eval" in str(f.get("name", "")).lower() or "eval product" in str(f.get("name", "")).lower()),
                None
            )

        if not matched_field:
            logger.warning(f"[gf_eval_service] [fetch_gf_eval_product_options][{request_type_id}] field {target_field_id} not found. Available fields: {[f.get('fieldId') for f in fields]}")
            return []

        valid_values = matched_field.get("validValues", [])
        return [
            {
                "value": str(val.get("value") or val.get("id") or val.get("label") or val),
                "label": str(val.get("label") or val.get("value") or val.get("name") or val),
                "id": str(val.get("id") or val.get("value") or "")
            }
            for val in valid_values
        ]

    except Exception as e:
        logger.error(f"[gf_eval_service] [fetch_gf_eval_product_options][{request_type_id}] ✗ {e}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


async def create_gf_eval_ticket(
    request: CreateGFEvalTicketRequest,
    session_data: Dict[str, Any],
):
    """
    Create a new GF Evaluation Request in JIRA (Agent/Atlassian staff only)
    """
    try:
        user_email = session_data.get("email", "unknown")
        user_display_name = session_data.get("displayName", "unknown")
        user_category = str(
            session_data.get("userCategory") or
            session_data.get("user_category") or
            session_data.get("accountType") or
            session_data.get("account_type") or
            session_data.get("type") or
            "external"
        ).lower()


        # Strict Agent / Atlassian authorization check
        allowed_agent_categories = ["internal", "staff", "agent", "atlassian"]
        if user_category not in allowed_agent_categories:
            logger.warning(f"[gf_eval_service] [create_gf_eval_ticket] unauthorized user={user_display_name} email={user_email} category={user_category}")
            return JSONResponse(
                status_code=403,
                content={
                    "success": False,
                    "error": "Only agents and staff members are authorized to submit a GF Eval Request."
                }
            )

        logger.info(f"[gf_eval_service] [create_gf_eval_ticket] started agent={user_display_name} email={user_email}")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"error": "Service Unavailable", "details": "Ticketing service is unavailable for now."}
            )

        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(
                status_code=500,
                content={"error": "Internal Server Error", "details": "Ticketing service is unavailable for now."}
            )

        # Validate field character lengths & numeric constraints
        if request.summary and len(request.summary.strip()) > 255:
            return JSONResponse(status_code=400, content={"success": False, "error": "Summary cannot exceed 255 characters."})

        if request.customerName and len(request.customerName.strip()) > 255:
            return JSONResponse(status_code=400, content={"success": False, "error": "Customer Name cannot exceed 255 characters."})

        if request.customerEmail and len(request.customerEmail.strip()) > 255:
            return JSONResponse(status_code=400, content={"success": False, "error": "Customer Email cannot exceed 255 characters."})

        if request.d365Opportunity and len(request.d365Opportunity.strip()) > 255:
            return JSONResponse(status_code=400, content={"success": False, "error": "D365 Opportunity cannot exceed 255 characters."})

        if request.duration is not None:
            try:
                dur_val = float(request.duration)
                if dur_val <= 0:
                    return JSONResponse(status_code=400, content={"success": False, "error": "License Duration must be a positive number greater than 0."})
            except ValueError:
                return JSONResponse(status_code=400, content={"success": False, "error": "License Duration must be a valid number."})

        # Validate Description character length (max 5,000 characters)
        raw_desc_text = ""
        if isinstance(request.description, str):
            import re
            raw_desc_text = re.sub(r'<[^>]+>', '', request.description).strip()
        elif isinstance(request.description, dict):
            raw_desc_text = str(request.description)

        if len(raw_desc_text) > 5000:
            return JSONResponse(status_code=400, content={"success": False, "error": "Description cannot exceed 5,000 characters."})
        
        sd_id = request.serviceDeskId or settings.JIRA_SERVICE_DESK_ID or "100"
        gf_req_type_id = settings.JIRA_GF_EVAL_REQUEST_TYPE_ID
        req_id = request.requestTypeId or gf_req_type_id

        # Fetch Request Type Fields Metadata from Jira Service Desk API
        rt_fields = []
        if sd_id and req_id:
            try:
                fields_resp = await jira_client.get_service_desk_request_type_fields(sd_id, req_id)
                if isinstance(fields_resp, dict):
                    rt_fields = fields_resp.get("requestTypeFields") or fields_resp.get("values") or []
                elif isinstance(fields_resp, list):
                    rt_fields = fields_resp
            except Exception as metadata_err:
                logger.warning(f"[gf_eval_service] [create_gf_eval_ticket] ✗ request type fields requestTypeId={req_id} {metadata_err}")

        # Map field names to actual fieldIds from Jira Request Type metadata
        field_map = {}
        for f in rt_fields:
            if isinstance(f, dict):
                fid = f.get("fieldId")
                fname = (f.get("name") or "").lower()
                if fid and fname:
                    field_map[fname] = fid

        # Resolve field IDs dynamically (prefer settings, fallback to metadata name match)
        gf_eval_prod_field = settings.JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD or next((fid for fname, fid in field_map.items() if "product" in fname or "gf eval" in fname), None)
        host_id_field = settings.JIRA_GF_EVAL_HOST_ID_CUSTOM_FIELD or next((fid for fname, fid in field_map.items() if "host" in fname), None)
        license_type_field = settings.JIRA_GF_EVAL_LICENSE_TYPE_CUSTOM_FIELD or next((fid for fname, fid in field_map.items() if "license" in fname), None)
        duration_field = settings.JIRA_GF_EVAL_DURATION_CUSTOM_FIELD or next((fid for fname, fid in field_map.items() if "duration" in fname), None)
        site_id_field = settings.JIRA_SITEID_CUSTOM_FIELD or next((fid for fname, fid in field_map.items() if "site" in fname), None)

        def format_option_val(fid, val, is_multi=False, for_issue_api=False):
            if not fid:
                return val
            field_def = next((f for f in rt_fields if isinstance(f, dict) and f.get("fieldId") == fid), None)
            valid_vals = field_def.get("validValues", []) if field_def else []

            def get_single(v_raw):
                v_str = str(v_raw).strip()
                matched = next(
                    (item for item in valid_vals if isinstance(item, dict) and (
                        str(item.get("label")).lower() == v_str.lower() or
                        str(item.get("value")).lower() == v_str.lower() or
                        str(item.get("id")).lower() == v_str.lower()
                    )),
                    None
                )
                if matched:
                    lbl = str(matched.get("label") or matched.get("value") or v_str)
                    opt_id = str(matched.get("value") or matched.get("id") or "")
                    if opt_id.isdigit():
                        return {"id": opt_id}
                    else:
                        return {"value": lbl}
                elif v_str.isdigit():
                    return {"id": v_str}
                else:
                    return {"value": v_str}

            if is_multi:
                vals_list = val if isinstance(val, list) else [val]
                return [get_single(v) for v in vals_list]
            else:
                return get_single(val)

        # Build custom fields for GF Eval Request portal creation
        request_field_values: Dict[str, Any] = {
            "summary": request.summary
        }

        # Prepare secondary update fields for issue update API
        update_fields: Dict[str, Any] = {}

        # Collect valid field IDs configured on the Service Desk request type form
        rt_field_ids = {
            f.get("fieldId") for f in rt_fields
            if isinstance(f, dict) and f.get("fieldId")
        }

        if request.gfEvalProducts and len(request.gfEvalProducts) > 0 and gf_eval_prod_field:
            val_fmt = format_option_val(gf_eval_prod_field, request.gfEvalProducts, is_multi=True, for_issue_api=True)
            update_fields[gf_eval_prod_field] = val_fmt
            if gf_eval_prod_field in rt_field_ids:
                request_field_values[gf_eval_prod_field] = format_option_val(gf_eval_prod_field, request.gfEvalProducts, is_multi=True, for_issue_api=False)

        if request.licenseType and str(request.licenseType).strip() and license_type_field:
            val_fmt = format_option_val(license_type_field, request.licenseType, is_multi=False, for_issue_api=True)
            update_fields[license_type_field] = val_fmt
            if license_type_field in rt_field_ids:
                request_field_values[license_type_field] = format_option_val(license_type_field, request.licenseType, is_multi=False, for_issue_api=False)

        if request.duration is not None and str(request.duration).strip() and duration_field:
            try:
                dur_val = float(request.duration)
                update_fields[duration_field] = dur_val
                if duration_field in rt_field_ids:
                    request_field_values[duration_field] = dur_val
            except ValueError:
                pass

        if request.hostId and str(request.hostId).strip() and host_id_field:
            host_val = str(request.hostId).strip()
            update_fields[host_id_field] = host_val
            if host_id_field in rt_field_ids:
                request_field_values[host_id_field] = host_val

        if request.siteId and site_id_field:
            site_val = str(request.siteId).strip()
            update_fields[site_id_field] = site_val
            if site_id_field in rt_field_ids:
                request_field_values[site_id_field] = site_val

        # Process description while preserving ADF structure, formatting, and embedded media
        if request.description:
            if isinstance(request.description, dict) and request.description.get("type") == "doc":
                update_fields["description"] = await _resolve_description_adf_field(request.description, jira_client)
            elif isinstance(request.description, str) and request.description.strip():
                desc_str = request.description.strip()
                if desc_str.startswith("{") and "type" in desc_str:
                    try:
                        import json
                        parsed_adf = json.loads(desc_str)
                        if isinstance(parsed_adf, dict) and parsed_adf.get("type") == "doc":
                            update_fields["description"] = await _resolve_description_adf_field(parsed_adf, jira_client)
                        else:
                            update_fields["description"] = parsed_adf
                    except Exception:
                        pass

                if "description" not in update_fields:
                    import re
                    parts = re.split(r'</p>|<br\s*/?>', desc_str)
                    content_nodes = []
                    for part in parts:
                        cleaned_text = re.sub(r'<[^>]+>', '', part).strip()
                        if cleaned_text:
                            content_nodes.append({
                                "type": "paragraph",
                                "content": [{"type": "text", "text": cleaned_text}]
                            })
                    if not content_nodes:
                        clean_all = re.sub(r'<[^>]+>', '', desc_str).strip()
                        if clean_all:
                            content_nodes.append({
                                "type": "paragraph",
                                "content": [{"type": "text", "text": clean_all}]
                            })
                    if content_nodes:
                        update_fields["description"] = {
                            "type": "doc",
                            "version": 1,
                            "content": content_nodes
                        }

        body: Dict[str, Any] = {
            "serviceDeskId": sd_id,
            "requestTypeId": req_id,
            "requestFieldValues": request_field_values,
            "isAdfRequest": True
        }

        # Set ticket Reporter to the logged-in agent / user (instead of Service Account)
        agent_account_id = (
            session_data.get("accountId") or
            session_data.get("account_id") or
            session_data.get("sub")
        )
        if not agent_account_id and user_email and user_email != "unknown":
            try:
                agent_account_id = await _ensure_requester_account_id(jira_client, user_email)
            except Exception as reporter_err:
                logger.warning(f"[gf_eval_service] [create_gf_eval_ticket] ✗ accountId email={user_email} {reporter_err}")

        if agent_account_id:
            body["raiseOnBehalfOf"] = str(agent_account_id)
            update_fields["reporter"] = {"accountId": str(agent_account_id)}
            logger.info(f"[gf_eval_service] [create_gf_eval_ticket] raiseOnBehalfOf accountId={agent_account_id}")

        logger.info(f"[gf_eval_service] [create_gf_eval_ticket] payload serviceDeskId={body.get('serviceDeskId')} requestTypeId={body.get('requestTypeId')}")

        created_request = await jira_client.create_gf_eval_ticket(body, update_fields=update_fields if update_fields else None)

        if created_request and not "error" in created_request:
            issue_key = created_request.get("issueKey")
            logger.info(f"[gf_eval_service] [create_gf_eval_ticket][{issue_key}] ✓ created by={user_display_name} email={user_email}")

            # Submit dynamic JSM form answers if provided
            if issue_key and request.form and isinstance(request.form, dict):
                answers_dict = request.form.get("answers")
                if answers_dict:
                    # Pass form ID from frontend (set during form design fetch) for direct attachment
                    resolved_form_id = request.form.get("formId") or None
                    logger.info(f"[gf_eval_service] [create_gf_eval_ticket][{issue_key}] submitting form answers formId={resolved_form_id}")
                    await jira_client.submit_jsm_form(issue_key, answers_dict, form_template_id=resolved_form_id, request_type_id=req_id)
                    from features.jira.services.eval_service import ensure_original_submission
                    await ensure_original_submission(jira_client, issue_key)

            target_customer_email = request.customerEmail or user_email
            schedule_gf_eval = None
            if issue_key and target_customer_email:
                schedule_gf_eval = (issue_key, target_customer_email, jira_client)

            await activity_logger.log(
                ticket_id=issue_key,
                session_data=session_data,
                action="GF_EVAL_REQUEST_CREATED",
                metadata=[{"field": "Ticket", "ticketId": issue_key, "summary": f"GF Eval Ticket created"}]
            )

            return {
                "success": True,
                "message": "GF Evaluation request created successfully",
                "data": created_request,
                "issue_key": issue_key,
                "_schedule_gf_eval": schedule_gf_eval,
            }

        if not created_request or "error" in created_request:
            status_code = created_request.get("status_code", 500) if created_request else 500
            raw_error = created_request.get("error", "") if created_request else ""

            user_facing_error = "Unable to create evaluation request. Please verify the provided details and try again."

            if raw_error:
                try:
                    import json
                    parsed_err = json.loads(raw_error) if isinstance(raw_error, str) else raw_error
                    if isinstance(parsed_err, dict):
                        if "errorMessage" in parsed_err and parsed_err["errorMessage"]:
                            user_facing_error = str(parsed_err["errorMessage"])
                        elif "errorMessages" in parsed_err and isinstance(parsed_err["errorMessages"], list) and len(parsed_err["errorMessages"]) > 0:
                            user_facing_error = ". ".join(str(msg) for msg in parsed_err["errorMessages"])
                        elif "errors" in parsed_err and isinstance(parsed_err["errors"], dict) and len(parsed_err["errors"]) > 0:
                            err_items = [f"{k}: {v}" for k, v in parsed_err["errors"].items()]
                            user_facing_error = f"Invalid field inputs — {'; '.join(err_items)}"
                except Exception:
                    if isinstance(raw_error, str) and len(raw_error) < 150 and not raw_error.startswith("{"):
                        user_facing_error = raw_error

            return JSONResponse(
                status_code=status_code,
                content={"success": False, "error": user_facing_error}
            )

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[gf_eval_service] [create_gf_eval_ticket] ✗ {e}\n{traceback.format_exc()}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": "Unable to process request at this time. Please try again later."}
        )
