"use client";

import React, { createContext, useContext, useState, ReactNode, useCallback, useRef } from 'react';
import { X, FileUp, CheckCircle, AlertCircle, Maximize2, Minus, Loader2 } from 'lucide-react';
import { Progress, Flex, Text, Button } from '@/components/ui';
import { useJira } from './JiraContext';
import { http } from '@/lib/http';
import { groupSiblingsIntoBlocks } from '@/utils/jiraAdapter';
import { normalizeFilesForUpload } from '@/utils/fileUtils';
import { uploadFileToS3Core } from '@/utils/s3UploadCore';

const S3_THRESHOLD = 100 * 1024 * 1024; // 100MB

export const buildAttachmentUploadUrl = (
  issueKey: string,
  isCreationUpload: boolean
) => {
  let url = `/api/jira/tickets/${encodeURIComponent(issueKey)}/attachments`;
  if (isCreationUpload) url += '?skip_email=true';
  return url;
};

export interface FileProgress {
  fileName: string;
  status: 'pending' | 'uploading' | 'success' | 'error';
  percent: number;
}

export interface UploadJob {
  id: string;
  title?: string;
  status: 'uploading' | 'processing' | 'completed' | 'error';
  progress: Record<string, FileProgress>;
  message: string;
}

interface ActiveRequestState {
  xhrList: XMLHttpRequest[];
  abortController: AbortController;
}

interface UploadContextType {
  jobs: Record<string, UploadJob>;
  addJob: (id: string, title?: string, fileNames?: string[]) => void;
  updateJobProgress: (id: string, fileName: string, progress: Partial<FileProgress>) => void;
  updateJobStatus: (id: string, status: UploadJob['status'], message?: string) => void;
  removeJob: (id: string) => void;
  clearCompletedJobs: () => void;
  startUploadJob: (issueKey: string, files: File[], descriptionHTML?: string, inlineFiles?: File[]) => Promise<void> | void;
  registerActiveRequest: (jobId: string, req: { xhr?: XMLHttpRequest; abortController?: AbortController }) => void;
  deregisterActiveXhr: (jobId: string, xhr: XMLHttpRequest) => void;
}

const UploadContext = createContext<UploadContextType | undefined>(undefined);

const UploadJobItem = ({ job, removeJob }: { job: UploadJob; removeJob: (id: string) => void }) => {
  const isDone = job.status === 'completed';
  const isError = job.status === 'error';
  const isProcessing = job.status === 'processing';
  const fileList = Object.values(job.progress);

  let overallPercent = fileList.length
    ? Math.round(fileList.reduce((acc, f) => acc + f.percent, 0) / fileList.length)
    : (isDone ? 100 : 0);

  if (!isDone && !isError && overallPercent >= 100) {
    overallPercent = 99;
  }

  const [displayPercent, setDisplayPercent] = useState(0);

  React.useEffect(() => {
    if (isDone) {
      setDisplayPercent(100);
      return;
    }
    if (isError) {
      return;
    }

    // Set up an interval to animate the display percent towards overallPercent smoothly
    const interval = setInterval(() => {
      setDisplayPercent(prev => {
        if (prev >= overallPercent) {
          // If we reached the target overallPercent (e.g. 99%), and we are still processing,
          // let it slowly creep towards 99% (if not there yet) to show active progress
          /* istanbul ignore next */
          if (overallPercent === 99 && prev < 99) {
            return Math.min(99, prev + 0.1);
          }
          return prev;
        }

        // Smoothly interpolate towards the target overallPercent
        const diff = overallPercent - prev;
        const increment = Math.max(0.5, diff * 0.1); // adjust speed factor as needed
        return Math.min(overallPercent, prev + increment);
      });
    }, 50); // 20 updates per second for super smooth UI!

    return () => clearInterval(interval);
  }, [overallPercent, isDone, isError]);

  const displayPercentRounded = Math.round(displayPercent);

  return (
    <div className="space-y-2">
      <Flex justify="between" align="start" className="mb-1">
        <div className="flex-1 min-w-0 pr-2">
          <Text size="sm" weight="semibold" className="truncate block text-neutral-900 dark:text-neutral-100">
            {job.title || `Upload Job ${job.id}`}
          </Text>
          <Flex gap="xs" align="center">
            {isProcessing && <Loader2 className="w-3 h-3 animate-spin text-brand-primary shrink-0" />}
            <Text
              size="xs"
              className={`${isError ? 'whitespace-normal break-words' : 'truncate'} block text-neutral-500 dark:text-neutral-400`}
              title={job.message}
            >
              {job.message}
            </Text>
          </Flex>
        </div>
        <Flex align="center" gap="xs" className="shrink-0">
          {isDone ? (
            <CheckCircle className="w-5 h-5 text-green-500" />
          ) : isError ? (
            <AlertCircle className="w-5 h-5 text-red-500" />
          ) : (
            <Text size="sm" weight="bold" className="text-brand-primary dark:text-brand-light">{displayPercentRounded}%</Text>
          )}
          <Button
            variant="ghost"
            size="xs"
            className="h-5 w-5 p-0 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 rounded"
            onClick={() => removeJob(job.id)}
            title="Cancel upload"
          >
            <X className="w-3 h-3" />
          </Button>
        </Flex>
      </Flex>

      {!isDone && !isError && <Progress value={displayPercent} size="sm" />}

      {/* File breakdown (kept visible during upload and on error so users see which files succeeded vs failed) */}
      {fileList.length > 0 && !isDone && (
        <div className="mt-2 space-y-1 pl-2 border-l-2 border-neutral-100 dark:border-neutral-800">
          {fileList.map((file) => {
            const filePercent = file.percent;
            const statusLabel =
              file.status === 'error'
                ? 'Failed'
                : file.status === 'success' && isError
                  ? 'Uploaded'
                  : `${filePercent}%`;
            const statusColorClass =
              file.status === 'error'
                ? 'text-red-600 dark:text-red-400 font-medium'
                : file.status === 'success' && isError
                  ? 'text-green-600 dark:text-green-400 font-medium'
                  : 'text-neutral-500 dark:text-neutral-400';
            return (
              <Flex key={file.fileName} justify="between" align="center" gap="xs" className="text-xs">
                <Text size="xs" className="truncate max-w-[180px] text-neutral-700 dark:text-neutral-300" title={file.fileName}>{file.fileName}</Text>
                <Text size="xs" className={`shrink-0 ${statusColorClass}`}>{statusLabel}</Text>
              </Flex>
            );
          })}
        </div>
      )}
    </div>
  );
};

export function UploadProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<Record<string, UploadJob>>({});
  const [isMinimized, setIsMinimized] = useState(false);
  const { sessionToken } = useJira();
  const activeRequestsRef = useRef<Record<string, { xhrList: XMLHttpRequest[]; abortController: AbortController }>>({});

  const registerActiveRequest = useCallback((jobId: string, request: { xhr?: XMLHttpRequest; abortController?: AbortController }) => {
    if (!activeRequestsRef.current[jobId]) {
      activeRequestsRef.current[jobId] = {
        xhrList: [],
        abortController: request.abortController || new AbortController()
      };
    }
    if (request.xhr) {
      activeRequestsRef.current[jobId].xhrList.push(request.xhr);
    }
    if (request.abortController) {
      activeRequestsRef.current[jobId].abortController = request.abortController;
    }
  }, []);

  const deregisterActiveXhr = useCallback((jobId: string, xhr: XMLHttpRequest) => {
    if (activeRequestsRef.current[jobId]) {
      activeRequestsRef.current[jobId].xhrList = activeRequestsRef.current[jobId].xhrList.filter(x => x !== xhr);
    }
  }, []);

  const addJob = useCallback((id: string, title?: string, fileNames: string[] = []) => {
    const initialProgress: Record<string, FileProgress> = {};
    fileNames.forEach(name => {
      initialProgress[name] = {
        fileName: name,
        status: 'pending',
        percent: 0,
      };
    });

    setJobs((prev) => ({
      ...prev,
      [id]: {
        id,
        title,
        status: 'uploading',
        progress: initialProgress,
        message: 'Starting upload...',
      },
    }));
    setIsMinimized(false);
  }, []);

  const updateJobProgress = useCallback((id: string, fileName: string, fileProgress: Partial<FileProgress>) => {
    setJobs((prev) => {
      const job = prev[id];
      if (!job) return prev;

      const currentFileProgress = job.progress[fileName] || {
        fileName,
        status: 'pending',
        percent: 0,
      };

      return {
        ...prev,
        [id]: {
          ...job,
          progress: {
            ...job.progress,
            [fileName]: { ...currentFileProgress, ...fileProgress },
          },
        },
      };
    });
  }, []);

  const updateJobStatus = useCallback((id: string, status: UploadJob['status'], message?: string) => {
    setJobs((prev) => {
      const job = prev[id];
      if (!job) return prev;
      return {
        ...prev,
        [id]: {
          ...job,
          status,
          message: message !== undefined ? message : job.message,
        },
      };
    });
  }, []);

  const removeJob = useCallback((id: string) => {
    // Abort active requests first
    const activeReq = activeRequestsRef.current[id];
    if (activeReq) {
      if (activeReq.xhrList) {
        activeReq.xhrList.forEach((xhr) => {
          try { xhr.abort(); } catch (e) { }
        });
      }
      if (activeReq.abortController) {
        try { activeReq.abortController.abort(); } catch (e) { }
      }
      delete activeRequestsRef.current[id];
    }

    setJobs((prev) => {
      const newJobs = { ...prev };
      delete newJobs[id];
      return newJobs;
    });
  }, []);

  const clearCompletedJobs = useCallback(() => {
    setJobs((prev) => {
      // Abort and clear ALL jobs on header close X button click
      Object.keys(prev).forEach((id) => {
        const activeReq = activeRequestsRef.current[id];
        if (activeReq) {
          if (activeReq.xhrList) {
            activeReq.xhrList.forEach((xhr) => {
              try { xhr.abort(); } catch (e) { }
            });
          }
          if (activeReq.abortController) {
            try { activeReq.abortController.abort(); } catch (e) { }
          }
          delete activeRequestsRef.current[id];
        }
      });
      return {};
    });
  }, []);

  const startUploadJob = useCallback(
    async (issueKey: string, files: File[], descriptionHTML?: string, inlineFiles: File[] = []) => {
      const jobId = issueKey;

      // Convert any HEIC/HEIF files to JPEG before starting the background upload job
      const processedFiles = await normalizeFilesForUpload(files);
      const processedInlineFiles = await normalizeFilesForUpload(inlineFiles);

      const allFiles = [...processedFiles, ...processedInlineFiles];
      const fileNames = allFiles.map(f => f.name);
      addJob(jobId, `Ticket ${issueKey}`, fileNames);

      const abortController = new AbortController();
      const signal = abortController.signal;
      activeRequestsRef.current[jobId] = {
        xhrList: [],
        abortController
      };

      if (allFiles.length === 0) {
        updateJobStatus(jobId, 'completed', 'No attachments to upload.');
        return;
      }

      const jsmAttachments = allFiles.filter(f => f.size <= S3_THRESHOLD);
      const s3Attachments = allFiles.filter(f => f.size > S3_THRESHOLD);
      const uploadResults: { success: boolean; fileName: string; data?: any; isS3?: boolean }[] = [];


      try {
        // 1. Upload JSM attachments via XHR
        for (const file of jsmAttachments) {
          if (signal.aborted) throw new Error('Aborted');

          await new Promise<void>((resolve, reject) => {
            updateJobProgress(jobId, file.name, { status: 'uploading', percent: 0 });
            const formData = new FormData();
            formData.append("files", file);

            const BACKEND_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
            const xhr = new XMLHttpRequest();

            if (activeRequestsRef.current[jobId]) {
              activeRequestsRef.current[jobId].xhrList.push(xhr);
            }

            const attachmentUrl = `${BACKEND_URL}${buildAttachmentUploadUrl(issueKey, true)}`;
            xhr.open('POST', attachmentUrl, true);

            if (sessionToken) {
              xhr.setRequestHeader('Authorization', `Bearer ${sessionToken}`);
            }
            xhr.withCredentials = true;

            xhr.upload.onprogress = (event) => {
              if (event.lengthComputable) {
                const percent = Math.round((event.loaded / event.total) * 100);
                updateJobProgress(jobId, file.name, { percent });
              }
            };

            const cleanup = () => {
              if (activeRequestsRef.current[jobId]) {
                activeRequestsRef.current[jobId].xhrList = activeRequestsRef.current[jobId].xhrList.filter(x => x !== xhr);
              }
            };

            xhr.onload = () => {
              const status = xhr.status;
              const responseText = xhr.responseText;
              cleanup();
              if (status >= 200 && status < 300) {
                let responseData: any = {};
                try { responseData = JSON.parse(responseText); } catch (e) { }
                updateJobProgress(jobId, file.name, { status: 'success', percent: 100 });
                uploadResults.push({ success: true, fileName: file.name, data: responseData });
              } else {
                updateJobProgress(jobId, file.name, { status: 'error', percent: 0 });
                uploadResults.push({ success: false, fileName: file.name });
              }
              resolve();
            };

            xhr.onerror = () => {
              cleanup();
              updateJobProgress(jobId, file.name, { status: 'error', percent: 0 });
              uploadResults.push({ success: false, fileName: file.name });
              resolve();
            };

            xhr.onabort = () => {
              cleanup();
              updateJobProgress(jobId, file.name, { status: 'error', percent: 0 });
              uploadResults.push({ success: false, fileName: file.name });
              reject(new Error('Aborted'));
            };

            xhr.send(formData);
          });
        }

        // 2. Upload S3 attachments
        for (const file of s3Attachments) {
          if (signal.aborted) throw new Error('Aborted');
          updateJobProgress(jobId, file.name, { status: 'uploading', percent: 0 });

          const res = await uploadFileToS3Core({
            file,
            ticketKey: issueKey,
            skipComment: true,
            isCreation: true,
            signal,
            postJson: (url, body, init) => http.post(url, body, init),
            onProgress: (percent) => {
              updateJobProgress(jobId, file.name, { percent });
            },
            onXhrCreated: (xhr) => {
              if (activeRequestsRef.current[jobId]) {
                activeRequestsRef.current[jobId].xhrList.push(xhr);
              }
            },
            onXhrCleaned: (xhr) => {
              if (activeRequestsRef.current[jobId]) {
                activeRequestsRef.current[jobId].xhrList = activeRequestsRef.current[jobId].xhrList.filter(x => x !== xhr);
              }
            }
          });

          if (!res.success) {
            updateJobProgress(jobId, file.name, { status: 'error', percent: 0 });
            throw new Error(res.error || 'Upload failed');
          }

          updateJobProgress(jobId, file.name, { status: 'success', percent: 100 });
          uploadResults.push({ success: true, fileName: file.name, isS3: true });
        }

        // 3. Finalize Description for inline images
        if (inlineFiles.length > 0 && descriptionHTML) {
          if (signal.aborted) throw new Error('Aborted');
          updateJobStatus(jobId, 'processing', 'Finalizing ticket description...');
          const attachmentMap: Record<string, string> = {};
          uploadResults.forEach(res => {
            if (res.success && res.data) {
              let atts: any[] = [];
              if (Array.isArray(res.data)) {
                atts = res.data;
              } else if (res.data.data && Array.isArray(res.data.data)) {
                atts = res.data.data;
              } else if (res.data.attachments && Array.isArray(res.data.attachments)) {
                atts = res.data.attachments;
              }
              
              const match = atts.find((a: any) => {
                const aName = String(a.filename || a.name || '').toLowerCase();
                const resName = String(res.fileName || '').toLowerCase();
                return aName === resName || resName.includes(aName) || aName.includes(resName);
              });
              if (match) attachmentMap[res.fileName] = match.id;
              else if (atts.length > 0) attachmentMap[res.fileName] = atts[0].id;
            }
          });

          const parser = new DOMParser();
          const doc = parser.parseFromString(descriptionHTML, 'text/html');
          const blocks = groupSiblingsIntoBlocks(doc.body.childNodes, attachmentMap);

          if (blocks.length === 0) {
            blocks.push({ type: "paragraph", content: [{ type: "text", text: doc.body.textContent || '' }] });
          }

          if (blocks.length > 0) {
            if (signal.aborted) throw new Error('Aborted');
            await http.put(`/api/jira/tickets/${issueKey}`, {
              fields: { description: { type: "doc", version: 1, content: blocks } },
            }, { signal });
          }
        }

        const hasErrors = uploadResults.some(r => !r.success);
        updateJobStatus(jobId, hasErrors ? 'error' : 'completed', hasErrors ? 'Some attachments failed.' : 'Uploads finished successfully.');
        if (!hasErrors) {
          setTimeout(() => removeJob(jobId), 5000); // auto dismiss after 5s if success
        }
      } catch (err: any) {
        if (signal.aborted || err.message === 'Aborted') {
          // Upload was cancelled, activeRequestsRef is cleaned up in removeJob/clearCompletedJobs
          return;
        }
        updateJobStatus(jobId, 'error', err.message || 'An error occurred during upload.');
      } finally {
        delete activeRequestsRef.current[jobId];
      }
    },
    [addJob, updateJobProgress, updateJobStatus, sessionToken, removeJob]
  );

  const activeJobsList = Object.values(jobs);
  const allCompletedSuccessfully = activeJobsList.length > 0 && activeJobsList.every(job => job.status === 'completed');
  const totalFilesCount = activeJobsList.reduce((acc, job) => acc + Object.keys(job.progress).length, 0);

  return (
    <UploadContext.Provider
      value={{
        jobs,
        addJob,
        updateJobProgress,
        updateJobStatus,
        removeJob,
        clearCompletedJobs,
        startUploadJob,
        registerActiveRequest,
        deregisterActiveXhr
      }}
    >
      {children}
      {activeJobsList.length > 0 && (
        <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 w-80 shadow-2xl rounded-lg bg-card border border-neutral-200 dark:border-neutral-800/10 overflow-hidden transition-all duration-300">
          {!allCompletedSuccessfully && (
            <div className="flex items-center justify-between p-3 border-b border-neutral-100 dark:border-neutral-800/10">
              <Flex align="center" gap="sm">
                <FileUp className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                <Text size="sm" weight="bold" className="text-neutral-900 dark:text-neutral-100">Uploads ({totalFilesCount})</Text>
              </Flex>
              <Flex gap="xs">
                <Button
                  variant="ghost"
                  size="xs"
                  className="dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800/10"
                  onClick={() => setIsMinimized(!isMinimized)}
                >
                  {isMinimized ? <Maximize2 className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="dark:text-neutral-400 dark:hover:text-white dark:hover:bg-status-danger"
                  onClick={() => {
                    const hasActiveUploads = activeJobsList.some(job => job.status === 'processing' || job.status === 'uploading');
                    if (hasActiveUploads) {
                      const proceed = window.confirm("If you close, active uploads will be stopped. Do you want to proceed?");
                      if (!proceed) return;
                    }
                    clearCompletedJobs();
                  }}
                >
                  <X className="w-4 h-4" />
                </Button>
              </Flex>
            </div>
          )}

          {!isMinimized && (
            <div className="max-h-[300px] overflow-y-auto p-3 space-y-4 custom-scrollbar">
              {activeJobsList.map((job) => (
                <UploadJobItem key={job.id} job={job} removeJob={removeJob} />
              ))}
            </div>
          )}
        </div>
      )}
    </UploadContext.Provider>
  );
}

export const useUploadManager = () => {
  const context = useContext(UploadContext);
  if (context === undefined) {
    throw new Error('useUploadManager must be used within an UploadProvider');
  }
  return context;
};
