"use client";

import { useState, useCallback, useRef } from "react";
import {
  TicketOrganization,
  Ticket,
  TicketRequestType,
  CreateTicketRequest,
  TicketOrganizationResponse,
  TicketsResponse,
  TicketResponse,
  TicketRequestTypesResponse,
  CreateTicketResponse,
  TicketActivitiesResponse,
  UpdateTicketResponse,
  TicketTransition,
  TicketTransitionsResponse,
  JiraActivityItem,
  TicketUpdateData,
  JiraLocalActivityLogType,
} from "@/types/ticket";

import { logger } from "@/lib/logger";
import { http } from "@/lib/http";
import { SUBMISSION_TIMEOUT_MESSAGE, newIdempotencyKey, sendIdempotent } from "@/lib/idempotentRequest";

import { useJira } from "@/context/JiraContext";
import { useS3Upload } from "./useS3Upload";
import { ensureUniqueFilename, isHeicFile, convertHeicToJpeg, normalizeFilesForUpload } from "@/utils/fileUtils";
import { useUploadManager } from "@/context/UploadContext";
import { groupSiblingsIntoBlocks } from "@/utils/jiraAdapter";

type DashboardCounts = { unassigned: number; urgent: number; in_progress: number };

const COUNTS_CACHE_TTL_MS = 15000;
let countsCache: { value: DashboardCounts; timestamp: number } | null = null;
let countsInFlight: Promise<DashboardCounts | null> | null = null;

export type TicketLabelsUpdateResult =
  | { labels: string[]; status: 'success' }
  | { labels: string[]; status: 'partial-success'; warning: string };

export interface UseTicketServiceReturn {
  organizations: TicketOrganization[];
  tickets: Ticket[];
  requestTypes: TicketRequestType[];
  loading: boolean;
  error: string | null;
  hasAccess: boolean;
  fetchOrganization: () => Promise<void>;
  fetchTickets: (filters?: {
    status?: string;
    priority?: string;
    search?: string;
    filter?: string;
  }) => Promise<void>;
  fetchTicket: (ticketId: string) => Promise<Ticket | null>;
  createTicket: (data: CreateTicketRequest) => Promise<Ticket | null>;
  createEvalRequest: (data: any) => Promise<any | null>;
  createGFEvalRequest: (data: any) => Promise<any | null>;
  createTrainingRequest: (data: any) => Promise<any | null>;

  addComment: (ticketId: string, content: string, attachments?: File[], isPublic?: boolean, existingFiles?: string[], standardFileNames?: string[]) => Promise<{ success: boolean; message?: string }>;
  updateComment: (ticketId: string, commentId: string, content: string, attachments?: File[], existingFiles?: string[], keptAttachmentIds?: string[], standardFileNames?: string[], deletedAttachmentIds?: string[]) => Promise<{ success: boolean; message?: string }>;
  uploadAttachments: (ticketId: string, files: File[], existingFiles?: string[], jobTitle?: string, isAttachmentsTab?: boolean, skipEmail?: boolean, isGtc?: boolean) => Promise<any>;
  deleteAttachment: (ticketId: string, attachmentId: string, filename: string, attachmentUrl?: string) => Promise<{ success: boolean; message?: string }>;
  fetchRequestTypes: () => Promise<void>;
  fetchActivities: (ticketId: string) => Promise<JiraLocalActivityLogType[]>;
  fetchTicketChangelog: (ticketId: string) => Promise<any>;
  updateTicket: (ticketId: string, data: TicketUpdateData) => Promise<Ticket | null>;
  fetchTransitions: (ticketId: string) => Promise<TicketTransition[]>;
  doTransition: (ticketId: string, transitionId: string) => Promise<boolean>;
  fetchAvailableLabels: (ticketId?: string) => Promise<string[]>;
  updateTicketLabels: (ticketId: string, labels: string[]) => Promise<TicketLabelsUpdateResult>;
  clearError: () => void;
  uploadProgress: Record<string, any>;
  isUploading: boolean;
  clearProgress: () => void;
  fetchCounts: () => Promise<DashboardCounts | null>;
}

export function useTicketService(): UseTicketServiceReturn {
  const {
    organizations,
    refreshAccess,
    sessionToken,
    loading: jiraLoading,
    error: jiraError,
  } = useJira();
  const { uploadFileToS3, progress: uploadProgress, isUploading, updateProgress, clearProgress } = useS3Upload();
  const { addJob, updateJobProgress, updateJobStatus, removeJob, registerActiveRequest, deregisterActiveXhr } = useUploadManager();

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [requestTypes, setRequestTypes] = useState<TicketRequestType[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const combinedLoading = loading || jiraLoading;
  const combinedError = error || jiraError;

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // One Idempotency-Key per create endpoint, kept after a failure so a retry cannot duplicate a
  // ticket that was created behind a timed-out response; dropped once the create succeeds.
  const createKeys = useRef<Record<string, string>>({});
  const createKeyFor = useCallback((scope: string) => (createKeys.current[scope] ??= newIdempotencyKey()), []);
  const settleCreateKey = useCallback((scope: string) => {
    delete createKeys.current[scope];
  }, []);

  const handleResponse = useCallback(async <T>(response: Response, type?: 'create' | 'update'): Promise<T> => {
    if (!response.ok) {
      if (response.status === 401) {
        throw new Error("Not authenticated");
      }
      if (response.status === 403) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || data.message || data.error || "No organization access");
      }
      if (response.status === 404) {
        throw new Error("Ticket not found");
      }
      if (response.status === 503) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || data.error || data.detail || "Not configured");
      }
      const errorData = await response.json().catch(() => ({}));
      logger.error(`--- [API ERROR] ${response.status} ${response.url}:`, errorData);

      let errorMessage = errorData.message ||
        (errorData.detail ? (typeof errorData.detail === 'string' ? errorData.detail : JSON.stringify(errorData.detail)) : null) ||
        errorData.details ||
        errorData.error;

      if (!errorMessage) {
        if (response.status === 413) {
          errorMessage = "Unable to submit your request now. Please check your network connection and try again.";
        } else if (type === 'create' && response.status >= 500) {
          errorMessage = SUBMISSION_TIMEOUT_MESSAGE;
        } else {
          errorMessage = `Request failed: ${response.status}`;
        }
      }

      if ((response.status === 400 || (typeof errorMessage === 'string' && errorMessage.includes('INVALID_INPUT'))) && (!errorData || !errorData.message)) {
        if (type === 'update') {
          errorMessage = "Your ticket update could not be completed. Please verify that your inputs contain valid content and formatting.";
        } else {
          errorMessage = "Your request could not be created. Please verify that all required fields are filled out correctly and the description contains valid formatting.";
        }
      }

      throw new Error(errorMessage);
    }
    return response.json() as Promise<T>;
  }, []);

  const fetchOrganization = useCallback(async () => {
    await refreshAccess();
  }, [refreshAccess]);

  const fetchTickets = useCallback(
    async (filters?: {
      status?: string;
      priority?: string;
      search?: string;
      filter?: string;
    }) => {
      setLoading(true);
      setError(null);

      try {
        const url = "/api/jira/tickets/search";

        const reqBody: Record<string, unknown> = {
          maxResults: 20,
        };
        if (filters?.status) reqBody.status = filters.status;
        if (filters?.priority) reqBody.priority = filters.priority;
        if (filters?.search) reqBody.search = filters.search;
        if (filters?.filter) reqBody.filter = filters.filter;

        const response = await http.post(url, reqBody);

        if (response.status === 403) {
          setTickets([]);
          setLoading(false);
          return;
        }

        const data = await handleResponse<TicketsResponse>(response);

        if (data.success) {
          setTickets(data.tickets);
        } else {
          setTickets([]);
          setError(data.message || "Failed to fetch tickets");
        }
      } catch (err: any) {
        setTickets([]);
        setError(err.message || "Failed to fetch tickets");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const fetchTicket = useCallback(
    async (ticketId: string): Promise<Ticket | null> => {
      setLoading(true);
      setError(null);

      try {
        const response = await http.get(
          `/api/jira/tickets/${ticketId}`,
        );

        const data = await handleResponse<TicketResponse>(response);

        if (data.success) {
          return data.ticket;
        } else {
          setError("Ticket not found");
          return null;
        }
      } catch (err: any) {
        setError(err.message || "Failed to fetch ticket");
        return null;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const createTicket = useCallback(
    async (ticketData: CreateTicketRequest): Promise<Ticket | null> => {
      setLoading(true);
      setError(null);

      try {
        const response = await sendIdempotent("post", "/api/jira/tickets", ticketData, createKeyFor("tickets"));

        const data = await handleResponse<CreateTicketResponse>(response, 'create');

        if (data.success && data.ticket) {
          settleCreateKey("tickets");
          await fetchTickets();
          return data.ticket;
        } else {
          setError(data.message || "Failed to create ticket");
          return null;
        }
      } catch (err: any) {
        setError(err.message || "Failed to create ticket");
        return null;
      } finally {
        setLoading(false);
      }
    },
    [fetchTickets],
  );

  const createEvalRequest = useCallback(
    async (evalData: any): Promise<any | null> => {
      setLoading(true);
      setError(null);

      try {
        const response = await sendIdempotent("post", "/api/jira/eval-request", evalData, createKeyFor("eval-request"));

        const data = await handleResponse<any>(response, 'create');

        if (data.success) {
          settleCreateKey("eval-request");
          await fetchTickets();
          return data;
        } else {
          setError(data.message || "Failed to create eval request");
          return null;
        }
      } catch (err: any) {
        setError(err.message || "Failed to create eval request");
        return null;
      } finally {
        setLoading(false);
      }
    },
    [fetchTickets],
  );

  const createGFEvalRequest = useCallback(
    async (gfEvalData: any): Promise<any | null> => {
      setLoading(true);
      setError(null);

      try {
        const response = await sendIdempotent("post", "/api/jira/gf-eval-request", gfEvalData, createKeyFor("gf-eval-request"));

        const data = await handleResponse<any>(response, 'create');

        if (data.success) {
          settleCreateKey("gf-eval-request");
          await fetchTickets();
          return data;
        } else {
          setError(data.message || "Failed to create GF eval request");
          return null;
        }
      } catch (err: any) {
        setError(err.message || "Failed to create GF eval request");
        return null;
      } finally {
        setLoading(false);
      }
    },
    [fetchTickets],
  );

  const createTrainingRequest = useCallback(
    async (trainingData: any): Promise<any | null> => {
      setLoading(true);
      setError(null);

      try {
        const response = await sendIdempotent("post", "/api/jira/training-request", trainingData, createKeyFor("training-request"));

        const data = await handleResponse<any>(response, 'create');

        if (data.success) {
          settleCreateKey("training-request");
          await fetchTickets();
          return data;
        } else {
          const message = data.error || data.message || "Failed to create training request";
          setError(message);
          return { success: false, error: message };
        }
      } catch (err: any) {
        const message = err.message || "Failed to create training request";
        setError(message);
        return { success: false, error: message };
      } finally {
        setLoading(false);
      }
    },
    [fetchTickets],
  );


  const updateTicket = useCallback(
    async (ticketId: string, ticketData: TicketUpdateData): Promise<Ticket | null> => {
      setLoading(true);
      setError(null);

      try {
        const response = await http.put(`/api/jira/tickets/${ticketId}`, ticketData);

        const data = await handleResponse<UpdateTicketResponse>(response, 'update');

        if (data.success !== false) {
          return data.ticket ?? (data as unknown as Ticket) ?? ({} as Ticket);
        } else {
          logger.error('Backend returned success:false ->', data);
          throw new Error(data.message || "Please review your content for any special characters or formatting issues and try again.");
        }
      } catch (err: any) {
        logger.error('Exception caught:', err.message, err);
        setError(err.message || "Failed to update ticket");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const fetchRequestTypes = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await http.get("/api/jira/request-types");

      const data = await handleResponse<TicketRequestTypesResponse>(response);

      if (data.success) {
        setRequestTypes(data.requestTypes);
      } else {
        setRequestTypes([]);
      }
    } catch (err: any) {
      setRequestTypes([]);
      setError(err.message || "Failed to fetch request types");
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Uploads one or more attachments to a ticket.
   * GTC attachments or files exceeding 100MB are routed directly to AWS S3.
   * Standard files <= 100MB are routed via standard JSM backend endpoint.
   */
  const uploadAttachments = useCallback(
    async (
      ticketId: string,
      files: File[],
      existingFiles: string[] = [],
      jobTitle: string = "Uploading comment attachments",
      isAttachmentsTab: boolean = false,
      skipEmail: boolean = false,
      isGtc: boolean = false
    ): Promise<any> => {
      setLoading(true);
      clearProgress();
      setError(null);

      // Convert any HEIC files to JPEG before uploading
      if (files && files.length > 0) {
        files = await normalizeFilesForUpload(files);
      }

      const BACKEND_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
      const results = [];

      const hasFiles = files && files.length > 0;
      const jobId = hasFiles ? `${ticketId}-${Date.now()}` : null;
      const abortController = new AbortController();
      const { signal } = abortController;

      // Pre-disambiguate filenames across the batch against existingFiles so that
      // addJob receives unique names for all files and progress tracking is 1:1
      const usedNames = [...existingFiles];
      const preparedFiles: { originalName: string; file: File; uploadName: string }[] = [];

      for (const file of (files || [])) {
        const isInline = file.name.startsWith('inline-');
        const uploadName = isInline ? file.name : ensureUniqueFilename(file.name, usedNames);
        usedNames.push(uploadName);

        const fileToUpload = uploadName !== file.name
          ? new File([file], uploadName, { type: file.type })
          : file;

        preparedFiles.push({ originalName: file.name, file: fileToUpload, uploadName });
      }

      if (jobId && preparedFiles.length > 0) {
        addJob(jobId, jobTitle, preparedFiles.map(p => p.uploadName));
        registerActiveRequest(jobId, { abortController });
      }

      try {
        const S3_THRESHOLD = 100 * 1024 * 1024; // 100MB

        for (const { originalName, file: fileToUpload, uploadName } of preparedFiles) {
          if (jobId) {
            updateJobStatus(jobId, 'uploading', `Uploading ${uploadName}...`);
          }

          // Route GTC uploads or files exceeding 100MB directly to AWS S3
          if (isGtc || fileToUpload.size > S3_THRESHOLD) {
            logger.info(`[S3 Upload] Routing ${uploadName} to S3 (isGtc=${isGtc}, ${(fileToUpload.size / 1024 / 1024).toFixed(2)} MB)...`);
            const s3Result = await uploadFileToS3(fileToUpload, ticketId, true, false, (fileName, percent, status) => {
              if (jobId) {
                const mappedStatus = status === 'success' ? 'success' : status === 'error' ? 'error' : 'uploading';
                updateJobProgress(jobId, uploadName, { percent, status: mappedStatus });
                if (status === 'completing') {
                  updateJobStatus(jobId, 'processing', `Finalizing Upload for ${uploadName}...`);
                }
              }
            }, signal, isAttachmentsTab, isGtc);
            if (!s3Result.success) {
              if (signal.aborted || s3Result.error === 'Aborted') {
                throw new DOMException('The user aborted a request.', 'AbortError');
              }
            }
            results.push({ success: s3Result.success, fileName: uploadName, originalName, error: s3Result.error, isS3: true, downloadUrl: s3Result.downloadUrl });
            continue;
          }

          const sizeMB = (fileToUpload.size / (1024 * 1024)).toFixed(2);
          logger.info(`[Upload XHR] Sending ${uploadName} with (${sizeMB} MB)...`);

          const result = await new Promise((resolve) => {
            const formData = new FormData();
            formData.append("files", fileToUpload);
            formData.append("is_attachments_tab", String(isAttachmentsTab));

            const xhr = new XMLHttpRequest();
            const queryParam = skipEmail ? '?skip_email=true' : '';
            xhr.open('POST', `${BACKEND_URL}/api/jira/tickets/${ticketId}/attachments${queryParam}`, true);

            if (sessionToken) {
              xhr.setRequestHeader('Authorization', `Bearer ${sessionToken}`);
            }

            xhr.withCredentials = true;

            if (jobId) {
              registerActiveRequest(jobId, { xhr });
            }

            xhr.upload.onprogress = (event) => {
              if (event.lengthComputable) {
                const percent = Math.round((event.loaded / event.total) * 100);
                updateProgress(uploadName, { status: 'uploading', percent });
                if (jobId) {
                  updateJobProgress(jobId, uploadName, { percent, status: 'uploading' });
                  if (percent === 100) {
                    updateJobStatus(jobId, 'processing', `Finalizing ${uploadName} on server...`);
                  }
                }
                logger.info(`Uploading ${uploadName}: ${percent}%`);
              }
            };

            xhr.onload = () => {
              if (jobId) {
                deregisterActiveXhr(jobId, xhr);
              }
              logger.info(`[Upload XHR] Finished for ${uploadName}. Status: ${xhr.status}`);
              if (xhr.status >= 200 && xhr.status < 300) {
                updateProgress(uploadName, { status: 'success', percent: 100 });
                if (jobId) {
                  updateJobProgress(jobId, uploadName, { percent: 100, status: 'success' });
                }
                try {
                  resolve({ success: true, data: JSON.parse(xhr.responseText) });
                } catch (e) {
                  resolve({ success: true, data: xhr.responseText });
                }
              } else {
                updateProgress(uploadName, { status: 'error', percent: 0 });
                if (jobId) {
                  updateJobProgress(jobId, uploadName, { percent: 0, status: 'error' });
                }
                resolve({ success: false, error: xhr.responseText, status: xhr.status });
              }
            };

            xhr.onerror = () => {
              if (jobId) {
                deregisterActiveXhr(jobId, xhr);
              }
              updateProgress(uploadName, { status: 'error', percent: 0 });
              if (jobId) {
                updateJobProgress(jobId, uploadName, { percent: 0, status: 'error' });
              }
              resolve({ success: false, error: "Network error" });
            };

            xhr.onabort = () => {
              if (jobId) {
                deregisterActiveXhr(jobId, xhr);
              }
              updateProgress(uploadName, { status: 'error', percent: 0 });
              if (jobId) {
                updateJobProgress(jobId, uploadName, { percent: 0, status: 'error' });
              }
              resolve({ success: false, message: "Upload aborted" });
            };

            xhr.send(formData);
          });

          results.push({ ...(result as object), fileName: uploadName, originalName });
        }

        const failed = results.filter(r => !(r as any).success);
        const succeeded = results.filter(r => (r as any).success);
        if (failed.length > 0) {
          const errMsg = succeeded.length > 0
            ? `${succeeded.length} uploaded, ${failed.length} failed. Please check your network connection and try again.`
            : `Failed to upload ${failed.length} attachment(s). Please check your network connection and try again.`;
          if (jobId) {
            updateJobStatus(jobId, 'error', errMsg);
          }
          setError(errMsg);
          return { success: false, results, message: errMsg };
        }

        if (jobId) {
          updateJobStatus(jobId, 'completed', 'Uploads finished successfully.');
          setTimeout(() => {
            removeJob(jobId);
          }, 5000);
        }

        return { success: true, results };
      } catch (err: any) {
        if (signal.aborted || err.name === 'AbortError' || err.message === 'Aborted') {
          logger.info('[Upload] Attachments upload aborted gracefully.');
          return { success: false, message: 'Upload aborted' };
        }
        if (jobId) {
          updateJobStatus(jobId, 'error', err.message || "Failed to upload attachments");
        }
        setError(err.message || "Failed to upload attachments");
        return { success: false, message: err.message || "Failed to upload attachments" };
      } finally {
        setLoading(false);
      }
    },
    [sessionToken, addJob, updateJobProgress, updateJobStatus, removeJob, registerActiveRequest, deregisterActiveXhr, uploadFileToS3, updateProgress]
  );

  const addComment = useCallback(
    async (ticketId: string, content: string, attachments?: File[], isPublic: boolean = true, existingFiles: string[] = [], standardFileNames?: string[]): Promise<{ success: boolean; message?: string }> => {
      setLoading(true);
      clearProgress();
      setError(null);

      let filesToProcess = attachments;
      if (filesToProcess && filesToProcess.length > 0) {
        filesToProcess = await normalizeFilesForUpload(filesToProcess);
      }

      const abortController = new AbortController();
      const { signal } = abortController;

      try {
        let updatedContent = content;
        const uploadedAttachmentIds: string[] = [];
        const filenameMap: Record<string, string> = {};

        // Extract inline image references from content so they are never added to the bottom files list
        const inlineImageNames = new Set<string>();
        if (typeof window !== 'undefined' && updatedContent) {
          const parser = new DOMParser();
          const doc = parser.parseFromString(updatedContent, 'text/html');
          doc.querySelectorAll('img').forEach(img => {
            const src = img.getAttribute('src') || '';
            const alt = img.getAttribute('alt') || '';
            if (src) inlineImageNames.add(src);
            if (alt) inlineImageNames.add(alt);
            const cleanSrc = (src.split('/').pop() || src).split('?')[0];
            if (cleanSrc) {
              inlineImageNames.add(cleanSrc);
              inlineImageNames.add(cleanSrc.toLowerCase());
            }
          });
        }

        if (filesToProcess && filesToProcess.length > 0) {
          const uploadResult = await uploadAttachments(ticketId, filesToProcess, existingFiles, "Uploading comment attachments", false);
          if (uploadResult && !uploadResult.success && uploadResult.message === 'Upload aborted') {
            return { success: false, message: 'Upload aborted' };
          }
          let succeededS3Count = 0;
          if (uploadResult && uploadResult.results) {
            const standardNamesSet = standardFileNames ? new Set(standardFileNames.map(n => n.toLowerCase())) : null;

            uploadResult.results.forEach((r: any) => {
              if (r.isS3 && r.success && r.downloadUrl) {
                succeededS3Count++;
                updatedContent += `\n[[S3_ATTACHMENT|${r.fileName}|${r.downloadUrl}]]`;
              }
              if (!r.success || !r.data) return;

              const d = r.data;
              const atts = Array.isArray(d) ? d : d?.attachments ? d.attachments : d?.data ? (Array.isArray(d.data) ? d.data : [d.data]) : [d];

              atts.forEach((att: any) => {
                const id = String(att.id || att.mediaId || '');
                const fname = att.filename || att.name || att.fileName;
                const origName = r.fileName;
                const rawOriginalName = r.originalName;

                if (fname) {
                  filenameMap[fname] = id;
                  filenameMap[fname.toLowerCase()] = id;
                }
                if (origName) {
                  filenameMap[origName] = id;
                  filenameMap[origName.toLowerCase()] = id;
                }
                if (rawOriginalName) {
                  filenameMap[rawOriginalName] = id;
                  filenameMap[rawOriginalName.toLowerCase()] = id;
                }

                // Determine whether this file was explicitly uploaded as a standard attachment
                const isInline = (
                  (rawOriginalName && rawOriginalName.toLowerCase().startsWith('inline-')) ||
                  (origName && origName.toLowerCase().startsWith('inline-')) ||
                  (fname && fname.toLowerCase().startsWith('inline-')) ||
                  (rawOriginalName && inlineImageNames.has(rawOriginalName.toLowerCase())) ||
                  (origName && inlineImageNames.has(origName.toLowerCase())) ||
                  (fname && inlineImageNames.has(fname.toLowerCase()))
                );

                const isStandard = !isInline && (
                  !standardNamesSet ||
                  (rawOriginalName && standardNamesSet.has(rawOriginalName.toLowerCase())) ||
                  (origName && standardNamesSet.has(origName.toLowerCase())) ||
                  (fname && standardNamesSet.has(fname.toLowerCase()))
                );

                if (id && isStandard && !uploadedAttachmentIds.includes(id)) {
                  uploadedAttachmentIds.push(id);
                }
              });
            });
          }

          // If all uploads failed and there is no comment text, avoid posting an empty comment
          if (uploadResult && !uploadResult.success) {
            const plainText = (updatedContent || '').replace(/<[^>]*>/g, '').trim();
            const hasAnyUploadedInline = Object.keys(filenameMap).length > 0;
            if (!plainText && uploadedAttachmentIds.length === 0 && succeededS3Count === 0 && !hasAnyUploadedInline) {
              return { success: false, message: uploadResult.message || 'Failed to upload attachments' };
            }
          }
        }

        let commentPayload = updatedContent;
        if (typeof window !== 'undefined' && updatedContent) {
          const parser = new DOMParser();
          const doc = parser.parseFromString(updatedContent, 'text/html');

          const inlineImages = Array.from(doc.querySelectorAll('img'));
          const tempAttachmentMap: Record<string, string> = {};

          inlineImages.forEach(img => {
            const src = img.getAttribute('src') || '';
            const alt = img.getAttribute('alt') || '';

            if (src.startsWith('data:image/') || src.startsWith('blob:')) {
              const jpgAlt = alt.replace(/\.heic$/i, '.jpg').replace(/\.heif$/i, '.jpg');
              const mappedAlt = filenameMap[alt] || filenameMap[alt.toLowerCase()] || filenameMap[jpgAlt] || filenameMap[jpgAlt.toLowerCase()] || alt;
              tempAttachmentMap[src] = mappedAlt;
              if (alt) tempAttachmentMap[alt] = mappedAlt;
              if (jpgAlt) tempAttachmentMap[jpgAlt] = mappedAlt;
            } else {
              const cleanName = (src.split('/').pop() || src).split('?')[0];
              const cleanJpgName = cleanName.replace(/\.heic$/i, '.jpg').replace(/\.heif$/i, '.jpg');
              const mappedName = filenameMap[cleanName] || filenameMap[cleanName.toLowerCase()] || filenameMap[cleanJpgName] || filenameMap[cleanJpgName.toLowerCase()] || cleanName;
              tempAttachmentMap[src] = mappedName;
              if (alt) tempAttachmentMap[alt] = mappedName;
              if (cleanJpgName) tempAttachmentMap[cleanJpgName] = mappedName;
            }
          });

          const blocks = groupSiblingsIntoBlocks(doc.body.childNodes, tempAttachmentMap);
          if (blocks.length > 0) {
            commentPayload = JSON.stringify({ type: "doc", version: 1, content: blocks });
          }
        }

        const formData = new FormData();
        if (commentPayload) {
          formData.append("comment", commentPayload);
        }
        formData.append("public", isPublic.toString());
        if (uploadedAttachmentIds.length > 0) {
          formData.append("attachment_ids", JSON.stringify(uploadedAttachmentIds));
        }

        const response = await http.post(`/api/jira/tickets/${ticketId}/comment`, formData);

        const data = await handleResponse<{ success: boolean; message?: string }>(response, 'create');
        return data.success !== false ? { ...data, success: true } : { success: false, message: data.message };
      } catch (err: any) {
        if (signal.aborted || err.name === 'AbortError' || err.message === 'Aborted') {
          logger.info('[Upload] Comment attachment upload aborted gracefully.');
          return { success: false, message: 'Upload aborted' };
        }
        logger.error("Failed to add comment:", err);
        setError(err.message || "Unable to submit your request now. Please check your network connection and try again.");
        return { success: false, message: err.message || "Unable to submit your request now. Please check your network connection and try again." };
      } finally {
        setLoading(false);
      }
    },
    [handleResponse, uploadAttachments]
  );

  const fetchActivities = useCallback(
    async (ticketId: string): Promise<JiraLocalActivityLogType[]> => {
      setLoading(true);
      setError(null);

      try {
        const response = await http.get(
          `/api/jira/tickets/${ticketId}/local-activities`
        );

        const data = await handleResponse<any>(response);

        const response2 = await http.get(
          `/api/jira/tickets/${ticketId}/activities`
        );

        const data2 = await handleResponse<any>(response2);
        logger.info("--- [DEBUG] Activities Response 2:", data2);

        if (Array.isArray(data)) {
          return data;
        }

        if (data && typeof data === 'object') {
          return data.activities || data.changelog || data.histories || data.values || (data.success ? [] : []);
        }

        return [];
      } catch (err: any) {
        logger.error("Failed to fetch activities:", err);
        return [];
      } finally {
        setLoading(false);
      }
    },
    [handleResponse]
  );

  const fetchTicketChangelog = useCallback(
    async (ticketId: string): Promise<any> => {
      try {
        const response = await http.get(
          `/api/jira/tickets/${ticketId}/activities`
        );

        const data = await handleResponse<any>(response);
        return data?.statusHistory || data?.activities || null;
      } catch (err: any) {
        logger.error("Failed to fetch ticket changelog:", err);
        return null;
      }
    },
    []
  );

  const fetchTransitions = useCallback(
    async (ticketId: string): Promise<TicketTransition[]> => {
      setLoading(true);
      setError(null);

      try {
        const response = await http.get(
          `/api/jira/tickets/${ticketId}/transitions`
        );

        const data = await handleResponse<TicketTransitionsResponse>(response);
        return data.transitions || [];
      } catch (err: any) {
        setError(err.message || "Failed to fetch transitions");
        return [];
      } finally {
        setLoading(false);
      }
    },
    [handleResponse]
  );

  const deleteAttachment = useCallback(
    async (ticketId: string, attachmentId: string, filename: string, attachmentUrl?: string): Promise<{ success: boolean; message?: string }> => {
      setLoading(true);
      setError(null);
      try {
        // attachmentUrl carries the underlying S3 objectKey, letting the backend identify the exact
        // file being deleted instead of matching by filename alone (duplicate-named uploads would
        // otherwise all get removed together).
        const attachmentUrlParam = attachmentUrl ? `&attachment_url=${encodeURIComponent(attachmentUrl)}` : "";
        const url = `/api/jira/attachments/${attachmentId}?ticket_key=${encodeURIComponent(ticketId)}&filename=${encodeURIComponent(filename)}${attachmentUrlParam}`;
        const response = await http.delete(url);
        const data = await handleResponse<any>(response);
        if (response.ok) {
          return { success: true };
        }
        return { success: false, message: data.detail || data.message || "Failed to delete attachment" };
      } catch (err: any) {
        logger.error("Failed to delete attachment:", err);
        return { success: false, message: err.message || "Failed to delete attachment" };
      } finally {
        setLoading(false);
      }
    },
    [handleResponse]
  );

  const doTransition = useCallback(
    async (ticketId: string, transitionId: string): Promise<boolean> => {
      setLoading(true);
      setError(null);
      try {
        const response = await http.post(`/api/jira/tickets/${ticketId}/transitions`, { transition_id: transitionId });
        if (response.status === 204) return true;
        const data = await handleResponse<{ success: boolean; message?: string }>(response);
        return data.success !== false;
      } catch (err: any) {
        logger.error("Failed to update transition:", err);
        setError(err.message || "Failed to update transition");
        return false;
      } finally {
        setLoading(false);
      }
    },
    [handleResponse]
  );

  const fetchAvailableLabels = useCallback(
    async (ticketId?: string): Promise<string[]> => {
      try {
        const query = ticketId ? `?ticket_key=${encodeURIComponent(ticketId)}` : "";
        const response = await http.get(`/api/jira/labels${query}`);
        const data = await handleResponse<{ success: boolean; labels?: string[] }>(response);
        return Array.isArray(data?.labels) ? data.labels : [];
      } catch (err: any) {
        logger.error("Failed to fetch available labels:", err);
        return [];
      }
    },
    [handleResponse]
  );

  const updateTicketLabels = useCallback(
    async (ticketId: string, labels: string[]): Promise<TicketLabelsUpdateResult> => {
      setLoading(true);
      setError(null);
      try {
        const response = await http.put(`/api/jira/tickets/${ticketId}/labels`, { labels });
        const data = await handleResponse<{
          success: boolean;
          labels?: string[];
          message?: string;
          partial_success?: boolean;
          error?: string;
        }>(response, 'update');
        const resolvedLabels = Array.isArray(data.labels) ? data.labels : labels;
        if (data.partial_success) {
          const warning = data.error || "Labels were updated in Jira, but failed to synchronize with DynamoDB";
          logger.warn("Label update partial success (Jira updated, DynamoDB sync pending):", warning);
          return { labels: resolvedLabels, status: 'partial-success', warning };
        }
        if (data.success !== false) {
          return { labels: resolvedLabels, status: 'success' };
        }
        throw new Error(data.message || data.error || "Failed to update labels");
      } catch (err: any) {
        logger.error("Failed to update ticket labels:", err);
        setError(err.message || "Failed to update labels");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [handleResponse]
  );

  const fetchCounts = useCallback(async () => {
    const now = Date.now();
    if (countsCache && now - countsCache.timestamp < COUNTS_CACHE_TTL_MS) {
      return countsCache.value;
    }

    if (countsInFlight) {
      return countsInFlight;
    }

    countsInFlight = (async () => {
      try {
        const response = await http.get("/api/jira/tickets/counts");
        const data = await handleResponse<{ success: boolean; counts: DashboardCounts }>(response);
        if (data?.counts) {
          countsCache = { value: data.counts, timestamp: Date.now() };
        }
        return data.counts;
      } catch (err) {
        console.error("Failed to fetch dashboard counts", err);
        return null;
      } finally {
        countsInFlight = null;
      }
    })();

    try {
      return await countsInFlight;
    } catch (err) {
      /* istanbul ignore next */
      logger.error("Failed to fetch dashboard counts", err);
      /* istanbul ignore next */
      return null;
    }
  }, [handleResponse]);

  const updateComment = useCallback(
    async (ticketId: string, commentId: string, content: string, attachments?: File[], existingFiles: string[] = [], keptAttachmentIds: string[] = [], standardFileNames?: string[], deletedAttachmentIds?: string[]): Promise<{ success: boolean; message?: string }> => {
      setLoading(true);
      setError(null);
      try {
        let filesToProcess = attachments;
        if (filesToProcess && filesToProcess.length > 0) {
          filesToProcess = await normalizeFilesForUpload(filesToProcess);
        }

        let updatedContent = content;
        const allKeptAttachmentIds = [...keptAttachmentIds];
        const filenameMap: Record<string, string> = {};

        // Extract inline image references from content so they are never added to the bottom files list
        const inlineImageNames = new Set<string>();
        if (typeof window !== 'undefined' && updatedContent) {
          const parser = new DOMParser();
          const doc = parser.parseFromString(updatedContent, 'text/html');
          doc.querySelectorAll('img').forEach(img => {
            const src = img.getAttribute('src') || '';
            const alt = img.getAttribute('alt') || '';
            if (src) inlineImageNames.add(src);
            if (alt) inlineImageNames.add(alt);
            const cleanSrc = (src.split('/').pop() || src).split('?')[0];
            if (cleanSrc) {
              inlineImageNames.add(cleanSrc);
              inlineImageNames.add(cleanSrc.toLowerCase());
            }
          });
        }

        if (filesToProcess && filesToProcess.length > 0) {
          const uploadResult = await uploadAttachments(ticketId, filesToProcess, existingFiles, "Uploading comment attachments", false);
          if (uploadResult && !uploadResult.success && uploadResult.message === 'Upload aborted') {
            return { success: false, message: 'Upload aborted' };
          }
          if (uploadResult && uploadResult.results) {
            const standardNamesSet = standardFileNames ? new Set(standardFileNames.map(n => n.toLowerCase())) : null;

            uploadResult.results.forEach((r: any) => {
              if (r.isS3 && r.success && r.downloadUrl) {
                updatedContent += `\n[[S3_ATTACHMENT|${r.fileName}|${r.downloadUrl}]]`;
              }
              if (!r.success || !r.data) return;

              const d = r.data;
              const atts = Array.isArray(d) ? d : d?.attachments ? d.attachments : d?.data ? (Array.isArray(d.data) ? d.data : [d.data]) : [d];

              atts.forEach((att: any) => {
                const id = String(att.id || att.mediaId || '');
                const fname = att.filename || att.name || att.fileName;
                const origName = r.fileName;
                const rawOriginalName = r.originalName;

                if (fname) {
                  filenameMap[fname] = id;
                  filenameMap[fname.toLowerCase()] = id;
                }
                if (origName) {
                  filenameMap[origName] = id;
                  filenameMap[origName.toLowerCase()] = id;
                }
                if (rawOriginalName) {
                  filenameMap[rawOriginalName] = id;
                  filenameMap[rawOriginalName.toLowerCase()] = id;
                }

                // Determine whether this file was explicitly uploaded as a standard attachment
                const isInline = (
                  (rawOriginalName && rawOriginalName.toLowerCase().startsWith('inline-')) ||
                  (origName && origName.toLowerCase().startsWith('inline-')) ||
                  (fname && fname.toLowerCase().startsWith('inline-')) ||
                  (rawOriginalName && inlineImageNames.has(rawOriginalName.toLowerCase())) ||
                  (origName && inlineImageNames.has(origName.toLowerCase())) ||
                  (fname && inlineImageNames.has(fname.toLowerCase()))
                );

                const isStandard = !isInline && (
                  !standardNamesSet ||
                  (rawOriginalName && standardNamesSet.has(rawOriginalName.toLowerCase())) ||
                  (origName && standardNamesSet.has(origName.toLowerCase())) ||
                  (fname && standardNamesSet.has(fname.toLowerCase()))
                );

                // Only standard files attached via "Attach files" are added to allKeptAttachmentIds
                if (id && isStandard && !allKeptAttachmentIds.includes(id)) {
                  allKeptAttachmentIds.push(id);
                }
              });
            });
          }
        }

        let commentPayload = updatedContent;
        if (typeof window !== 'undefined' && updatedContent) {
          const parser = new DOMParser();
          const doc = parser.parseFromString(updatedContent, 'text/html');
          const inlineImages = Array.from(doc.querySelectorAll('img'));
          const tempAttachmentMap: Record<string, string> = {};

          inlineImages.forEach(img => {
            const src = img.getAttribute('src') || '';
            const alt = img.getAttribute('alt') || '';

            if (src.startsWith('data:image/') || src.startsWith('blob:')) {
              const jpgAlt = alt.replace(/\.heic$/i, '.jpg').replace(/\.heif$/i, '.jpg');
              const mappedAlt = filenameMap[alt] || filenameMap[alt.toLowerCase()] || filenameMap[jpgAlt] || filenameMap[jpgAlt.toLowerCase()] || alt;
              tempAttachmentMap[src] = mappedAlt;
              if (alt) tempAttachmentMap[alt] = mappedAlt;
              if (jpgAlt) tempAttachmentMap[jpgAlt] = mappedAlt;
            } else {
              const cleanName = (src.split('/').pop() || src).split('?')[0];
              const cleanJpgName = cleanName.replace(/\.heic$/i, '.jpg').replace(/\.heif$/i, '.jpg');
              const mappedName = filenameMap[cleanName] || filenameMap[cleanName.toLowerCase()] || filenameMap[cleanJpgName] || filenameMap[cleanJpgName.toLowerCase()] || cleanName;
              tempAttachmentMap[src] = mappedName;
              if (alt) tempAttachmentMap[alt] = mappedName;
              if (cleanJpgName) tempAttachmentMap[cleanJpgName] = mappedName;
            }
          });

          const blocks = groupSiblingsIntoBlocks(doc.body.childNodes, tempAttachmentMap);
          if (blocks.length > 0) {
            commentPayload = JSON.stringify({ type: "doc", version: 1, content: blocks });
          }
        }

        const formData = new FormData();
        formData.append("comment", commentPayload);

        // Tell the backend which JIRA attachment IDs to preserve and attach (keeps request size < 5 KB)
        if (allKeptAttachmentIds.length > 0) {
          formData.append("keptAttachmentIds", JSON.stringify(allKeptAttachmentIds));
        }

        // Pass explicitly deleted attachment IDs to backend so orphaned attachments can be safely cleaned up
        if (deletedAttachmentIds && deletedAttachmentIds.length > 0) {
          formData.append("deleted_attachment_ids", JSON.stringify(deletedAttachmentIds));
        }

        const response = await http.put(`/api/jira/tickets/${ticketId}/comments/${commentId}`, formData);
        const data = await handleResponse<{ success: boolean; message?: string }>(response, 'update');
        return data.success !== false ? { success: true } : { success: false, message: data.message };
      } catch (err: any) {
        logger.error("Failed to update comment:", err);
        return { success: false, message: err.message || "Failed to update comment" };
      } finally {
        setLoading(false);
      }
    },
    [handleResponse, uploadAttachments, uploadFileToS3]
  );

  return {
    organizations,
    tickets,
    requestTypes,
    loading: combinedLoading,
    error: combinedError,
    hasAccess: true,
    fetchOrganization,
    fetchTickets,
    fetchTicket,
    createTicket,
    createEvalRequest,
    createGFEvalRequest,
    createTrainingRequest,

    updateTicket,
    addComment,
    updateComment,
    uploadAttachments,
    deleteAttachment,
    fetchRequestTypes,
    fetchActivities,
    fetchTicketChangelog,
    fetchTransitions,
    doTransition,
    fetchAvailableLabels,
    updateTicketLabels,
    clearError,
    clearProgress,
    uploadProgress,
    isUploading,
    fetchCounts,
  };
}
