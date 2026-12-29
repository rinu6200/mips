import { useRef, useState } from 'react';
import { SUBMISSION_TIMEOUT_MESSAGE, newIdempotencyKey, sendIdempotent } from '@/lib/idempotentRequest';
import { groupSiblingsIntoBlocks } from '@/utils/jiraAdapter';
import { isHeicFile, convertHeicToJpeg, normalizeFilesForUpload } from '@/utils/fileUtils';

export interface TicketInputData {
  serviceDeskId: string;
  requestTypeId: string;
  summary: string;
  description: string; // HTML string from the RichTextEditor
  priority: { id: string };
  participants?: { accountId: string }[];
  product_hierarchy?: { id: string; child?: { id: string } };
  support_request_type?: { id: string };
  organizations?: number[];
  internal_priority?: string;
  productL1?: string;
  productL2?: string;
  raiseOnBehalfOf?: string;
  attachments: File[];
  internal_cc?: { accountId: string }[];
  email_list?: string;
}

export interface TicketCreationResult {
  status: "success" | "partial_success" | "error";
  issue_key?: string;
  inlineFiles?: File[];
  processedDescription?: string; // HTML with inline image src replaced by filename — used by background job to patch
  message: string;
}

export function useCreateTicketWithAttachments() {
  const [isLoading, setIsLoading] = useState(false);
  // Kept after a failed create so a retry cannot duplicate a ticket created behind a timeout.
  const idempotencyKeyRef = useRef<string | null>(null);
  const [progressMessage, setProgressMessage] = useState<string>('');

  const createTicketWithAttachments = async (
    data: TicketInputData
  ): Promise<TicketCreationResult> => {
    // 1. Frontend validation
    if (!data.serviceDeskId || !data.requestTypeId || !data.summary || !data.description || !data.priority?.id) {
      const errorMsg = "Missing mandatory fields: serviceDeskId, requestTypeId, summary, description, and priority are required.";
      setProgressMessage(errorMsg);
      return { status: "error", message: errorMsg };
    }

    setIsLoading(true);
    setProgressMessage("Initializing ticket creation...");

    try {
      // Convert any HEIC attachments to JPEG
      if (data.attachments && data.attachments.length > 0) {
        data.attachments = await normalizeFilesForUpload(data.attachments);
      }

      // ── Step 1: Extract base64 inline images and replace with filename placeholders ──
      let processedDescriptionHTML = data.description;
      const inlineFiles: File[] = [];
      const usedInlineNames = new Set<string>((data.attachments || []).map(a => a.name.toLowerCase()));

      if (typeof window !== 'undefined' && (data.description.includes('data:image') || data.description.includes('blob:') || data.description.includes('/api/jira/attachments/'))) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(data.description, 'text/html');
        const imgs = doc.querySelectorAll('img');

        for (let i = 0; i < imgs.length; i++) {
          const img = imgs[i];
          const src = img.getAttribute('src');
          if (src && (src.startsWith('data:image') || src.startsWith('blob:') || src.startsWith('/api/jira/attachments/'))) {
            try {
              let mime = 'image/png';
              let fileName = `inline-${Date.now()}-${i}`;
              let file: File;

              const altName = img.getAttribute('alt');
              const genericNames = ['image.png', 'image.jpg', 'image.jpeg', 'image.gif', 'image.webp', 'image.svg'];
              const isGeneric = !altName || genericNames.includes(altName.toLowerCase());

              const getUniqueName = (desiredName: string, defaultName: string) => {
                if (desiredName && desiredName.includes('.') && !desiredName.startsWith('/') && !isGeneric) {
                  let candidate = desiredName;
                  let count = 1;
                  while (usedInlineNames.has(candidate.toLowerCase())) {
                    const lastDot = desiredName.lastIndexOf('.');
                    const name = lastDot !== -1 ? desiredName.slice(0, lastDot) : desiredName;
                    const ext = lastDot !== -1 ? desiredName.slice(lastDot) : '';
                    candidate = `${name}-${count}${ext}`;
                    count++;
                  }
                  usedInlineNames.add(candidate.toLowerCase());
                  return candidate;
                }
                usedInlineNames.add(defaultName.toLowerCase());
                return defaultName;
              };

              if (src.startsWith('data:image')) {
                mime = src.match(/:(.*?);/)?.[1] || 'image/png';
                const extension = mime.split('/')[1] || 'png';

                fileName = getUniqueName(altName || '', `${fileName}.${extension}`);

                const res = await fetch(src);
                const ab = await res.arrayBuffer();
                file = new File([ab], fileName, { type: mime });
              } else {
                const fetchOpts: RequestInit = src.startsWith('/api/jira/attachments/')
                  ? { credentials: 'include' }
                  : {};
                const res = await fetch(src, fetchOpts);
                const blob = await res.blob();
                mime = blob.type || 'image/png';
                const extension = mime.split('/')[1] || 'png';

                fileName = getUniqueName(altName || '', altName?.startsWith('inline-') ? altName : `inline-${Date.now()}-${i}.${extension}`);

                file = new File([blob], fileName, { type: mime });
              }

              try {
                if (isHeicFile(file)) {
                  file = await convertHeicToJpeg(file);
                }
              } catch (err) {
                console.error('[useCreateTicketWithAttachments] Inline HEIC conversion failed, using original file fallback:', err);
              }

              inlineFiles.push(file);

              // Replace src with converted filename — background upload job resolves this to a real media ID
              img.setAttribute('src', file.name);
              img.setAttribute('alt', file.name);
            } catch (e) {
              console.error("Failed to extract inline image:", e);
            }
          }
        }

        processedDescriptionHTML = doc.body.innerHTML;
      }

      // ── Step 2: Convert HTML → ADF (unresolved images are dropped silently) ──
      let fallbackText = "";
      if (typeof window !== 'undefined') {
        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = processedDescriptionHTML;
        fallbackText = (tempDiv.textContent || tempDiv.innerText || "").trim();
      }
      if (!fallbackText) {
        fallbackText = "Uploading inline images...";
      }

      let adfDescription: any = {
        version: 1,
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: fallbackText }] }]
      };

      if (typeof window !== 'undefined') {
        const parser = new DOMParser();
        const doc = parser.parseFromString(processedDescriptionHTML, 'text/html');

        const inlineImages = Array.from(doc.querySelectorAll('img'));
        const tempAttachmentMap: Record<string, string> = {};
        inlineImages.forEach(img => {
          const src = img.getAttribute('src') || '';
          const alt = img.getAttribute('alt') || '';
          if (src.startsWith('data:image/') || src.startsWith('blob:')) {
            tempAttachmentMap[src] = alt;
            if (alt) tempAttachmentMap[alt] = alt;
          } else {
            const cleanName = (src.split('/').pop() || src).split('?')[0];
            tempAttachmentMap[src] = cleanName;
            if (alt) tempAttachmentMap[alt] = cleanName;
          }
        });

        const blocks = groupSiblingsIntoBlocks(doc.body.childNodes, tempAttachmentMap);
        if (blocks.length > 0) {
          adfDescription = { version: 1, type: "doc", content: blocks };
        }
      }

      // ── Step 3: Build JSM payload with isAdfRequest: true ──
      const payload: any = {
        serviceDeskId: data.serviceDeskId,
        requestTypeId: data.requestTypeId,
        isAdfRequest: true,
        requestFieldValues: {
          summary: data.summary,
          description: adfDescription,
          priority: data.priority,
        }
      };

      if (data.raiseOnBehalfOf) {
        payload.raiseOnBehalfOf = data.raiseOnBehalfOf;
      }

      if (data.participants && data.participants.length > 0) {
        payload.requestFieldValues.participants = data.participants;
      }

      if (data.product_hierarchy) {
        payload.requestFieldValues.product_hierarchy = data.product_hierarchy;
      }

      if (data.support_request_type) {
        payload.requestFieldValues.support_request_type = data.support_request_type;
      }

      if (data.organizations && data.organizations.length > 0) {
        payload.requestFieldValues.organizations = data.organizations;
      }

      if (data.productL1) {
        payload.requestFieldValues.productL1 = data.productL1;
      }

      if (data.productL2) {
        payload.requestFieldValues.productL2 = data.productL2;
      }

      if (data.internal_priority) {
        payload.requestFieldValues.internal_priority = { id: data.internal_priority };
      }

      if (data.internal_cc && data.internal_cc.length > 0) {
        payload.requestFieldValues.internal_cc = data.internal_cc;
      }

      if (data.email_list) {
        payload.requestFieldValues.email_list = data.email_list;
      }

      // ── Step 4: POST to backend ──
      idempotencyKeyRef.current ??= newIdempotencyKey();
      const response = await sendIdempotent("post", "/api/jira/tickets", payload, idempotencyKeyRef.current);

      const responseText = await response.text();
      let responseData: any = {};
      try {
        responseData = JSON.parse(responseText);
      } catch (e) {
        console.error("Failed to parse response JSON:", responseText);
      }

      if (!response.ok) {
        console.error('--- Ticket Creation Error ---', { status: response.status, body: responseData });
        if (response.status >= 500 && !responseText.trim().startsWith("{")) {
          throw new Error(SUBMISSION_TIMEOUT_MESSAGE);
        }
        let errorMessage = responseData.message || responseData.detail || responseData.details || responseData.error || responseText || `Request failed with status ${response.status}`;
        if (response.status === 400 || (typeof errorMessage === 'string' && errorMessage.includes('INVALID_INPUT'))) {
          errorMessage = "Your request could not be created. Please verify that all required fields are filled out correctly and the description contains valid formatting.";
        }
        if (response.status === 422 && responseData.detail) {
          errorMessage = `Validation Error: ${JSON.stringify(responseData.detail)}`;
        }
        throw new Error(errorMessage);
      }

      const issueKey = responseData?.issue_key || responseData?.ticket?.issueKey || responseData?.issueKey;
      if (!issueKey) {
        throw new Error("Ticket created but no issue_key returned from the server.");
      }
      idempotencyKeyRef.current = null;

      setIsLoading(false);
      setProgressMessage("Ticket created successfully.");

      return {
        status: "success",
        issue_key: issueKey,
        inlineFiles,
        processedDescription: processedDescriptionHTML,
        message: "Ticket created successfully"
      };

    } catch (error: any) {
      setIsLoading(false);
      setProgressMessage("");
      return { status: "error", message: error.message };
    }
  };

  return { createTicketWithAttachments, isLoading, progressMessage };
}
