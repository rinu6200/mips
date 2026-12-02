import { renderHook, act } from "@testing-library/react";
import { useS3Upload } from "@/hooks/useS3Upload";

describe("useS3Upload", () => {
  let originalFetch: any;

  beforeEach(() => {
    jest.clearAllMocks();
    originalFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("completes full multipart S3 upload pipeline successfully with multiple parts", async () => {
    // 12MB file to trigger > 1 part (CHUNK_SIZE is 10MB)
    const largeBlob = new Uint8Array(11 * 1024 * 1024);
    const file = new File([largeBlob], "sample.bin", { type: "application/octet-stream" });
    const progressCallback = jest.fn();

    global.fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
      if (url.includes("/multipart/initiate")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ uploadId: "up-123", objectKey: "UN-100/sample.bin" }),
        });
      }
      if (url.includes("/multipart/presigned-url")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ url: "https://s3.amazonaws.com/presigned-part" }),
        });
      }
      if (url.includes("presigned-part")) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => '"etag-123"' },
        });
      }
      if (url.includes("/multipart/complete")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ downloadUrl: "https://s3.amazonaws.com/download/sample.bin" }),
        });
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    const { result } = renderHook(() => useS3Upload());

    let res: any;
    await act(async () => {
      res = await result.current.uploadFileToS3(
        file,
        "UN-100",
        false,
        false,
        progressCallback,
        undefined,
        false,
        true // isGtc
      );
    });

    expect(res.success).toBe(true);
    expect(res.downloadUrl).toBe("https://s3.amazonaws.com/download/sample.bin");
    expect(progressCallback).toHaveBeenCalledWith("sample.bin", 100, "success");
    expect(result.current.progress["sample.bin"].status).toBe("success");
  });

  it("handles abort signal cancellation during upload", async () => {
    const file = new File(["dummy"], "cancel.txt");
    const abortCtrl = new AbortController();
    abortCtrl.abort();

    const { result } = renderHook(() => useS3Upload());

    let res: any;
    await act(async () => {
      res = await result.current.uploadFileToS3(file, "UN-1", false, false, undefined, abortCtrl.signal);
    });

    expect(res.success).toBe(false);
    expect(res.error).toBe("Aborted");
  });

  it("handles failure during initiation phase", async () => {
    const file = new File(["dummy"], "fail.txt");

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ detail: "Invalid ticket key" }),
    });

    const { result } = renderHook(() => useS3Upload());

    let res: any;
    await act(async () => {
      res = await result.current.uploadFileToS3(file, "INVALID");
    });

    expect(res.success).toBe(false);
    expect(res.error).toBe("Invalid ticket key");
    expect(result.current.progress["fail.txt"].status).toBe("error");

    // Test clearProgress
    act(() => {
      result.current.clearProgress();
    });
    expect(Object.keys(result.current.progress).length).toBe(0);
  });

  it("handles failure during completion phase", async () => {
    const file = new File(["sample content"], "complete-fail.bin", { type: "application/octet-stream" });

    global.fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes("/multipart/initiate")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ uploadId: "up-fail", objectKey: "UN-100/complete-fail.bin" }),
        });
      }
      if (url.includes("/multipart/presigned-url")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ url: "https://s3.amazonaws.com/presigned-part-1" }),
        });
      }
      if (url.includes("presigned-part-1")) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => '"etag-123"' },
        });
      }
      if (url.includes("/multipart/complete")) {
        return Promise.resolve({
          ok: false,
          json: async () => ({ detail: "S3 complete error" }),
        });
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    const { result } = renderHook(() => useS3Upload());

    let res: any;
    await act(async () => {
      res = await result.current.uploadFileToS3(file, "UN-100");
    });

    expect(res.success).toBe(false);
    expect(res.error).toBe("S3 complete error");
  });

  it("retries chunk upload on network failure and succeeds on subsequent attempt", async () => {
    const file = new File(["sample content"], "retry-success.bin", { type: "application/octet-stream" });
    let s3Attempts = 0;

    global.fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes("/multipart/initiate")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ uploadId: "up-retry", objectKey: "UN-100/retry-success.bin" }),
        });
      }
      if (url.includes("/multipart/presigned-url")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ url: "https://s3.amazonaws.com/presigned-part" }),
        });
      }
      if (url.includes("presigned-part")) {
        s3Attempts++;
        if (s3Attempts === 1) {
          // First attempt fails with network error
          return Promise.reject(new TypeError("Failed to fetch"));
        }
        // Second attempt succeeds
        return Promise.resolve({
          ok: true,
          headers: { get: () => '"etag-retry-ok"' },
        });
      }
      if (url.includes("/multipart/complete")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ downloadUrl: "https://s3.amazonaws.com/download/retry-success.bin" }),
        });
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    const { result } = renderHook(() => useS3Upload());

    let res: any;
    await act(async () => {
      res = await result.current.uploadFileToS3(file, "UN-100");
    });

    expect(s3Attempts).toBe(2);
    expect(res.success).toBe(true);
    expect(result.current.progress["retry-success.bin"].status).toBe("success");
  });

  it("sends accurate telemetry payload with phase and partNumber on chunk failure", async () => {
    const file = new File(["sample content"], "telemetry-fail.bin", { type: "application/octet-stream" });
    let telemetryPayload: any = null;

    global.fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
      if (url.includes("/multipart/initiate")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ uploadId: "up-telem", objectKey: "UN-100/telemetry-fail.bin" }),
        });
      }
      if (url.includes("/multipart/presigned-url")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ url: "https://s3.amazonaws.com/presigned-part" }),
        });
      }
      if (url.includes("presigned-part")) {
        return Promise.resolve({
          ok: false,
          status: 500,
        });
      }
      if (url.includes("/multipart/log-error")) {
        telemetryPayload = JSON.parse(opts.body);
        return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    const { result } = renderHook(() => useS3Upload());

    let res: any;
    await act(async () => {
      res = await result.current.uploadFileToS3(file, "UN-100");
    });

    expect(res.success).toBe(false);
    expect(telemetryPayload).not.toBeNull();
    expect(telemetryPayload.ticketKey).toBe("UN-100");
    expect(telemetryPayload.filename).toBe("telemetry-fail.bin");
    expect(telemetryPayload.phase).toBe("chunk_upload");
    expect(telemetryPayload.partNumber).toBe(1);
  }, 25000);

  it("fails fast without 5 retries when presigned URL returns 401", async () => {
    const file = new File(["sample content"], "auth-fail.bin");
    let presignedAttempts = 0;

    global.fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes("/multipart/initiate")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ uploadId: "up-auth", objectKey: "UN-100/auth-fail.bin" }),
        });
      }
      if (url.includes("/multipart/presigned-url")) {
        presignedAttempts++;
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({ detail: "Unauthorized" }),
        });
      }
      if (url.includes("/multipart/log-error")) {
        return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    const { result } = renderHook(() => useS3Upload());

    let res: any;
    await act(async () => {
      res = await result.current.uploadFileToS3(file, "UN-100");
    });

    expect(res.success).toBe(false);
    expect(presignedAttempts).toBe(1); // Fails immediately, did NOT retry 5 times!
    expect(res.error).toContain("status: 401");
  }, 10000);

  describe("XMLHttpRequest direct path", () => {
    beforeEach(() => {
      (window as any).__USE_XHR_IN_TESTS__ = true;
    });

    afterEach(() => {
      delete (window as any).__USE_XHR_IN_TESTS__;
      jest.restoreAllMocks();
    });

    it("tracks progress and succeeds using XMLHttpRequest", async () => {
      const file = new File(["dummy file content for xhr testing"], "xhr-test.bin");
      const progressCallback = jest.fn();

      jest.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(function (this: any) {});
      jest.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (this: any) {
        this.getResponseHeader = jest.fn().mockReturnValue('"etag-xhr-123"');
        Object.defineProperty(this, 'status', { value: 200, writable: true, configurable: true });

        // Simulate progress
        if (this.upload && this.upload.onprogress) {
          this.upload.onprogress({ lengthComputable: true, loaded: 16, total: 32 });
        }
        // Simulate successful load
        setTimeout(() => {
          if (this.onload) this.onload();
        }, 0);
      });

      global.fetch = jest.fn().mockImplementation((url: string) => {
        if (url.includes("/multipart/initiate")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ uploadId: "up-xhr", objectKey: "UN-100/xhr-test.bin" }),
          });
        }
        if (url.includes("/multipart/presigned-url")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ url: "https://s3.amazonaws.com/xhr-part" }),
          });
        }
        if (url.includes("/multipart/complete")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ downloadUrl: "/api/jira/attachments/s3/download?objectKey=UN-100/xhr-test.bin" }),
          });
        }
        return Promise.reject(new Error(`Unexpected url: ${url}`));
      });

      const { result } = renderHook(() => useS3Upload());

      let res: any;
      await act(async () => {
        res = await result.current.uploadFileToS3(file, "UN-100", false, false, progressCallback);
      });

      expect(res.success).toBe(true);
      expect(progressCallback).toHaveBeenCalledWith("xhr-test.bin", 100, "success");
    });

    it("handles XHR ontimeout and onerror with centralized cleanup", async () => {
      const file = new File(["dummy content"], "xhr-error.bin");
      let attempts = 0;

      jest.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(function (this: any) {});
      jest.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (this: any) {
        attempts++;
        Object.defineProperty(this, 'status', { value: 500, writable: true, configurable: true });
        setTimeout(() => {
          if (attempts === 1 && this.ontimeout) {
            this.ontimeout();
          } else if (this.onerror) {
            this.onerror();
          }
        }, 0);
      });

      global.fetch = jest.fn().mockImplementation((url: string) => {
        if (url.includes("/multipart/initiate")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ uploadId: "up-xhr-err", objectKey: "UN-100/xhr-error.bin" }),
          });
        }
        if (url.includes("/multipart/presigned-url")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ url: "https://s3.amazonaws.com/xhr-error-part" }),
          });
        }
        if (url.includes("/multipart/log-error")) {
          return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
        }
        return Promise.reject(new Error(`Unexpected url: ${url}`));
      });

      const { result } = renderHook(() => useS3Upload());

      let res: any;
      await act(async () => {
        res = await result.current.uploadFileToS3(file, "UN-100");
      });

      expect(res.success).toBe(false);
      expect(attempts).toBeGreaterThanOrEqual(1);
    }, 25000);

    it("fails fast on non-retryable 404 client error without retrying 5 times", async () => {
      const file = new File(["sample content"], "not-found.bin");
      let presignedAttempts = 0;

      global.fetch = jest.fn().mockImplementation((url: string) => {
        if (url.includes("/multipart/initiate")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ uploadId: "up-404", objectKey: "UN-100/not-found.bin" }),
          });
        }
        if (url.includes("/multipart/presigned-url")) {
          presignedAttempts++;
          return Promise.resolve({
            ok: false,
            status: 404,
            statusText: "Not Found",
          });
        }
        if (url.includes("/multipart/log-error")) {
          return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
        }
        return Promise.reject(new Error(`Unexpected url: ${url}`));
      });

      const { result } = renderHook(() => useS3Upload());

      let res: any;
      await act(async () => {
        res = await result.current.uploadFileToS3(file, "UN-100");
      });

      expect(res.success).toBe(false);
      // Fails fast immediately: did NOT retry 5 times!
      expect(presignedAttempts).toBe(1);
      expect(res.error).toContain("status: 404");
    }, 10000);

    it("retries S3 PUT 403 (expired presigned URL) with a fresh presigned URL and succeeds", async () => {
      const file = new File(["sample content"], "expired-url.bin");
      let presignedAttempts = 0;
      let s3PutAttempts = 0;

      jest.spyOn(XMLHttpRequest.prototype, "open").mockImplementation(function (this: any) {});
      jest.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(function (this: any) {
        s3PutAttempts++;
        const attempt = s3PutAttempts;
        Object.defineProperty(this, "status", {
          value: attempt === 1 ? 403 : 200,
          writable: true,
          configurable: true,
        });
        this.getResponseHeader = jest.fn().mockImplementation((h: string) =>
          attempt === 1 ? null : h === "ETag" ? '"etag-fresh"' : null
        );
        setTimeout(() => {
          if (this.onload) this.onload();
        }, 0);
      });

      global.fetch = jest.fn().mockImplementation((url: string) => {
        if (url.includes("/multipart/initiate")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ uploadId: "up-403", objectKey: "UN-100/expired-url.bin" }),
          });
        }
        if (url.includes("/multipart/presigned-url")) {
          presignedAttempts++;
          return Promise.resolve({
            ok: true,
            json: async () => ({ url: `https://s3.amazonaws.com/part?attempt=${presignedAttempts}` }),
          });
        }
        if (url.includes("/multipart/complete")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ downloadUrl: "/api/jira/attachments/s3/download?objectKey=UN-100/expired-url.bin" }),
          });
        }
        return Promise.reject(new Error(`Unexpected url: ${url}`));
      });

      const { result } = renderHook(() => useS3Upload());

      let res: any;
      await act(async () => {
        res = await result.current.uploadFileToS3(file, "UN-100");
      });

      expect(res.success).toBe(true);
      expect(presignedAttempts).toBe(2);
      expect(s3PutAttempts).toBe(2);
    }, 10000);
  });

  it("retries S3 PUT 400 (RequestTimeout) and succeeds on subsequent attempt", async () => {
    const file = new File(["sample content"], "req-timeout.bin");
    let presignedAttempts = 0;
    let s3PutAttempts = 0;

    global.fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes("/multipart/initiate")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ uploadId: "up-400", objectKey: "UN-100/req-timeout.bin" }),
        });
      }
      if (url.includes("/multipart/presigned-url")) {
        presignedAttempts++;
        return Promise.resolve({
          ok: true,
          json: async () => ({ url: `https://s3.amazonaws.com/part-400?attempt=${presignedAttempts}` }),
        });
      }
      if (url.includes("s3.amazonaws.com/part-400")) {
        s3PutAttempts++;
        if (s3PutAttempts === 1) {
          return Promise.resolve({
            ok: false,
            status: 400,
            statusText: "Bad Request",
            headers: new Headers(),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ ETag: '"etag-ok"' }),
        });
      }
      if (url.includes("/multipart/complete")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ downloadUrl: "/api/jira/attachments/s3/download?objectKey=UN-100/req-timeout.bin" }),
        });
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    const { result } = renderHook(() => useS3Upload());

    let res: any;
    await act(async () => {
      res = await result.current.uploadFileToS3(file, "UN-100");
    });

    expect(res.success).toBe(true);
    expect(presignedAttempts).toBe(2);
    expect(s3PutAttempts).toBe(2);
  }, 10000);
});


