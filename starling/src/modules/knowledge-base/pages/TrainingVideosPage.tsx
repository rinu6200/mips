/* eslint-disable @next/next/no-img-element */
"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import {
  Video,
  Search,
  Play,
  Clock,
  Tag,
  X,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  FileText,
  Download,
  FolderOpen,
  Loader2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
export interface TrainingFolder {
  name: string;
  prefix: string;
}

export interface VideoItem {
  video_id: string;
  title: string;
  description?: string;
  video_source: "s3";
  thumbnail_url?: string;
  stream_url?: string;
  pdf_name?: string | null;
  pdf_url?: string | null;
  tags?: string[];
  category?: string;
  created_at: string;
  is_active?: boolean;
}

interface StreamUrlResponse {
  stream_url: string;
  video_id: string;
}

// ─────────────────────────────────────────────
// Safe URL, ID & Formatting Helpers
// ─────────────────────────────────────────────
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;

function isSafeVideoHubPath(url?: string | null): url is string {
  if (!url || typeof url !== "string") return false;
  if (CONTROL_CHARS_RE.test(url)) return false;
  if (!url.startsWith("/api/video-hub/")) return false;
  if (url.includes("//") || url.includes("..")) return false;
  return true;
}

function isSafeThumbnailUrl(url?: string | null): url is string {
  if (!url || typeof url !== "string") return false;
  if (CONTROL_CHARS_RE.test(url)) return false;
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function toSafeIdSlug(value: string): string {
  return (value || "item")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "item";
}

function formatVideoDate(value?: string): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// ─────────────────────────────────────────────
// Video Thumbnail (First-Frame Screenshot Extractor)
// ─────────────────────────────────────────────
function VideoThumbnail({ video }: { video: VideoItem }) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [isVisible, setIsVisible] = useState(
    () => typeof IntersectionObserver === "undefined"
  );
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isVisible || typeof IntersectionObserver === "undefined") return;
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isVisible, imgError]);

  if (isSafeThumbnailUrl(video.thumbnail_url) && !imgError) {
    return (
      <img
        src={video.thumbnail_url}
        alt={video.title}
        loading="lazy"
        onError={() => setImgError(true)}
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
      />
    );
  }

  if (isSafeVideoHubPath(video.stream_url) && !hasError) {
    const thumbSrc = isVisible
      ? video.stream_url.includes("#")
        ? video.stream_url
        : `${video.stream_url}#t=0.001`
      : undefined;

    return (
      <div ref={containerRef} className="relative w-full h-full bg-neutral-900 overflow-hidden">
        {/*
          HTML5 media fragment #t=0.001 with preload="metadata" instructs the browser
          to seek to the very first millisecond, render that exact first frame as the poster,
          and remain paused. Src is only attached once visible via IntersectionObserver.
        */}
        <video
          data-testid={`video-thumb-${video.video_id}`}
          src={thumbSrc}
          preload={isVisible ? "metadata" : "none"}
          muted
          playsInline
          onContextMenu={(e) => e.preventDefault()}
          onLoadedMetadata={(e) => {
            try {
              const el = e.currentTarget;
              if (el.currentTime === 0) {
                el.currentTime = 0.001;
              }
            } catch {
              /* ignore seek restrictions */
            }
          }}
          onLoadedData={() => setIsLoaded(true)}
          onSeeked={() => setIsLoaded(true)}
          onError={() => setHasError(true)}
          className={`w-full h-full object-cover group-hover:scale-105 transition-all duration-500 pointer-events-none ${isLoaded ? "opacity-100" : "opacity-0"
            }`}
        />
        {!isLoaded && (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-brand-primary/10 to-brand-primary/5 dark:bg-neutral-800">
            <Video className="w-10 h-10 text-brand-primary/30 animate-pulse" />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-brand-primary/10 to-brand-primary/5 dark:bg-neutral-800 gap-2 p-4 text-center">
      <div className="w-10 h-10 rounded-full bg-brand-primary/10 flex items-center justify-center text-brand-primary">
        <Video className="w-5 h-5" />
      </div>
      {video.category && (
        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
          {video.category}
        </span>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// S3 Video Player
// ─────────────────────────────────────────────
function S3VideoPlayer({
  video,
  onAuthFailure,
}: {
  video: VideoItem;
  onAuthFailure: (status: number) => boolean;
}) {
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const watchRecordedRef = useRef(false);

  useEffect(() => {
    watchRecordedRef.current = false;

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setStreamUrl(null);

    const fetchStreamUrl = async () => {
      try {
        const encodedId = encodeURIComponent(video.video_id);
        const response = await fetch(`/api/video-hub/videos/${encodedId}/stream-url`, {
          credentials: "include",
          signal: controller.signal,
        });
        if (onAuthFailure(response.status)) return;
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const data = (await response.json()) as StreamUrlResponse;
        if (!isSafeVideoHubPath(data?.stream_url)) {
          throw new Error("Invalid stream URL");
        }
        if (!controller.signal.aborted) {
          setStreamUrl(data.stream_url);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        console.error("[S3VideoPlayer] Failed to load video stream:", err);
        if (!controller.signal.aborted) {
          setError("Could not load video. Please try again.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchStreamUrl();

    return () => {
      controller.abort();
    };
  }, [video.video_id, retryCount, onAuthFailure]);

  const handlePlay = useCallback(async () => {
    if (watchRecordedRef.current) return;
    watchRecordedRef.current = true;
    try {
      const encodedId = encodeURIComponent(video.video_id);
      const response = await fetch(`/api/video-hub/videos/${encodedId}/watch`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (onAuthFailure(response.status)) return;
      if (!response.ok) {
        console.warn(`[S3VideoPlayer] Watch event returned status ${response.status}`);
      }
    } catch (err: unknown) {
      console.warn("[S3VideoPlayer] Failed to record watch event:", err);
    }
  }, [video.video_id, onAuthFailure]);

  if (loading) {
    return (
      <div className="w-full aspect-video bg-neutral-900 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-white/60 animate-spin" />
          <span className="text-white/50 text-[13px]">Loading video…</span>
        </div>
      </div>
    );
  }

  if (error || !streamUrl) {
    return (
      <div className="w-full aspect-video bg-neutral-900 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <AlertCircle className="w-8 h-8 text-red-400" />
          <span className="text-white/60 text-[13px]">{error || "Failed to load video."}</span>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setLoading(true);
              setRetryCount((prev) => prev + 1);
            }}
            className="flex items-center gap-1.5 text-[12px] text-white/60 hover:text-white transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full aspect-video bg-black">
      <video
        ref={videoRef}
        id={`video-player-${toSafeIdSlug(video.video_id)}`}
        src={streamUrl}
        className="w-full h-full"
        controls
        autoPlay
        controlsList="nodownload noremoteplayback"
        disablePictureInPicture
        onContextMenu={(e) => e.preventDefault()}
        onPlay={handlePlay}
        onError={() => setError("Could not play video. Please try again.")}
        preload="auto"
        playsInline
      />
    </div>
  );
}

// ─────────────────────────────────────────────
// VideoCard
// ─────────────────────────────────────────────
function VideoCard({
  video,
  onSelect,
}: {
  video: VideoItem;
  onSelect: (v: VideoItem) => void;
}) {
  const formattedDate = formatVideoDate(video.created_at);

  return (
    <button
      type="button"
      id={`video-card-${toSafeIdSlug(video.video_id)}`}
      onClick={() => onSelect(video)}
      className="group flex flex-col text-left w-full bg-card border border-border rounded-2xl overflow-hidden
        hover:border-brand-primary/40 hover:shadow-lg hover:shadow-brand-primary/5
        transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-brand-primary/40"
    >
      {/* Thumbnail with First-Frame Screenshot */}
      <div className="relative w-full aspect-video bg-gradient-to-br from-brand-primary/10 to-brand-primary/5 dark:bg-neutral-800 overflow-hidden">
        <VideoThumbnail video={video} />

        {/* Play overlay */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/30">
          <div className="w-14 h-14 rounded-full bg-white/90 flex items-center justify-center shadow-lg">
            <Play className="w-6 h-6 text-brand-primary ml-1" fill="currentColor" />
          </div>
        </div>

        {/* Format badge */}
        <span className="absolute top-3 right-3 px-2 py-0.5 bg-black/60 text-white text-[10px] font-bold rounded-full backdrop-blur-sm uppercase tracking-wide">
          VIDEO
        </span>

        {/* Category badge */}
        {video.category && (
          <span className="absolute top-3 left-3 px-2.5 py-1 bg-black/60 text-white text-[11px] font-semibold rounded-full backdrop-blur-sm">
            {video.category}
          </span>
        )}
      </div>

      {/* Info */}
      <div className="flex flex-col flex-1 p-4">
        <h3 className="text-[14px] font-semibold text-foreground leading-snug mb-1.5 line-clamp-2 group-hover:text-brand-primary transition-colors">
          {video.title}
        </h3>

        {video.description && (
          <p className="text-[12px] text-muted-foreground leading-relaxed line-clamp-2 mb-3">
            {video.description}
          </p>
        )}

        {video.tags && video.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-3">
            {video.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 px-2 py-0.5 bg-brand-primary/10 text-brand-primary text-[11px] font-medium rounded-full"
              >
                <Tag className="w-2.5 h-2.5" />
                {tag}
              </span>
            ))}
          </div>
        )}

        {video.pdf_name && (
          <div className="mb-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted text-[11px] font-medium text-foreground max-w-full">
            <FileText className="w-3.5 h-3.5 text-brand-primary shrink-0" />
            <span className="truncate">{video.pdf_name}</span>
          </div>
        )}

        <div className="mt-auto flex items-center justify-between">
          {formattedDate ? (
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Clock className="w-3 h-3" />
              {formattedDate}
            </div>
          ) : (
            <span />
          )}
          <span className="text-[12px] font-semibold text-brand-primary flex items-center gap-0.5 group-hover:gap-1.5 transition-all">
            Watch <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>
    </button>
  );
}

// ─────────────────────────────────────────────
// FolderCard
// ─────────────────────────────────────────────
function FolderCard({
  folder,
  onSelect,
}: {
  folder: TrainingFolder;
  onSelect: (f: TrainingFolder) => void;
}) {
  return (
    <button
      type="button"
      id={`folder-card-${toSafeIdSlug(folder.name)}`}
      onClick={() => onSelect(folder)}
      className="group flex flex-col text-left w-full bg-card border border-border rounded-2xl overflow-hidden
        hover:border-brand-primary/40 hover:shadow-lg hover:shadow-brand-primary/5
        transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-brand-primary/40"
    >
      <div
        className="relative w-full h-36 bg-gradient-to-br from-[#6a1b7a] via-[#561466] to-[#3c0d49] p-5 flex items-end overflow-hidden"
      >
        <div
          className="absolute inset-y-0 right-0 w-1/4 bg-white/95"
          style={{ clipPath: "polygon(35% 0, 100% 0, 100% 100%, 0 100%)" }}
        />
        <span className="relative z-10 text-white text-[14px] font-semibold tracking-tight pr-12 line-clamp-2">
          {folder.name}
        </span>
      </div>
      <div className="p-5 flex flex-col flex-1 gap-3">
        <h3 className="text-[15px] font-bold text-foreground group-hover:text-brand-primary transition-colors">
          {folder.name}
        </h3>
        <span className="mt-auto inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-primary group-hover:gap-2.5 transition-all">
          Launch Training <ArrowRight className="w-4 h-4" />
        </span>
      </div>
    </button>
  );
}

// ─────────────────────────────────────────────
// Main TrainingVideosPage
// ─────────────────────────────────────────────
export default function TrainingVideosPage() {
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const [folders, setFolders] = useState<TrainingFolder[]>([]);
  const [foldersLoading, setFoldersLoading] = useState(true);
  const [foldersError, setFoldersError] = useState<string | null>(null);
  const [folderSearch, setFolderSearch] = useState("");
  const [selectedFolder, setSelectedFolder] = useState<TrainingFolder | null>(null);

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<VideoItem | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const foldersAbortRef = useRef<AbortController | null>(null);
  const videosAbortRef = useRef<AbortController | null>(null);
  const pdfAbortRef = useRef<AbortController | null>(null);
  const videosRequestIdRef = useRef(0);
  const revokeTimersRef = useRef<number[]>([]);

  const handleAuthFailure = useCallback(
    (status: number): boolean => {
      if (status === 401) {
        routerRef.current.replace("/login?returnUrl=%2Fknowledge-base%2Ftraining-videos");
        return true;
      }
      if (status === 403) {
        routerRef.current.replace("/unauthorized?reason=training_videos");
        return true;
      }
      return false;
    },
    []
  );

  // Clean up pending AbortControllers and blob revoke timers on unmount
  useEffect(() => {
    const timers = revokeTimersRef.current;
    return () => {
      foldersAbortRef.current?.abort();
      videosAbortRef.current?.abort();
      pdfAbortRef.current?.abort();
      timers.forEach((id) => clearTimeout(id));
    };
  }, []);

  // Reset PDF error/download state and abort any in-flight download when switching videos
  useEffect(() => {
    pdfAbortRef.current?.abort();
    setPdfError(null);
    setDownloadingPdf(false);
  }, [selectedVideo?.video_id]);

  const fetchFolders = useCallback(async () => {
    foldersAbortRef.current?.abort();
    const controller = new AbortController();
    foldersAbortRef.current = controller;

    setFoldersLoading(true);
    setFoldersError(null);
    try {
      const res = await fetch("/api/video-hub/folders", {
        credentials: "include",
        signal: controller.signal,
      });
      if (handleAuthFailure(res.status)) return;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!controller.signal.aborted) {
        setFolders(data.folders || []);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!controller.signal.aborted) {
        setFoldersError("Failed to load training folders. Please try again later.");
      }
    } finally {
      if (!controller.signal.aborted) {
        setFoldersLoading(false);
      }
    }
  }, [handleAuthFailure]);

  const fetchVideos = useCallback(
    async (prefix?: string) => {
      videosAbortRef.current?.abort();
      const controller = new AbortController();
      videosAbortRef.current = controller;
      const reqId = ++videosRequestIdRef.current;

      setLoading(true);
      setError(null);
      setVideos([]);
      try {
        const query = prefix ? `?prefix=${encodeURIComponent(prefix)}` : "";
        const res = await fetch(`/api/video-hub/videos${query}`, {
          credentials: "include",
          signal: controller.signal,
        });
        if (handleAuthFailure(res.status)) return;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!controller.signal.aborted && reqId === videosRequestIdRef.current) {
          setVideos(data.videos || []);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted && reqId === videosRequestIdRef.current) {
          setError("Failed to load videos. Please try again later.");
        }
      } finally {
        if (!controller.signal.aborted && reqId === videosRequestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [handleAuthFailure]
  );

  useEffect(() => {
    fetchFolders();
  }, [fetchFolders]);

  const handleSelectFolder = useCallback(
    (folder: TrainingFolder) => {
      setSelectedFolder(folder);
      setSelectedVideo(null);
      setSearch("");
      setSelectedCategory(null);
      fetchVideos(folder.prefix);
    },
    [fetchVideos]
  );

  const handleDownloadPdf = useCallback(
    async (video: VideoItem) => {
      if (!isSafeVideoHubPath(video.pdf_url)) {
        setPdfError("Invalid PDF URL.");
        return;
      }
      pdfAbortRef.current?.abort();
      const controller = new AbortController();
      pdfAbortRef.current = controller;

      setDownloadingPdf(true);
      setPdfError(null);
      try {
        const separator = video.pdf_url.includes("?") ? "&" : "?";
        const downloadUrl = `${video.pdf_url}${separator}download=1`;
        const res = await fetch(downloadUrl, {
          credentials: "include",
          redirect: "manual",
          signal: controller.signal,
        });

        // Large PDFs (>8 MiB) redirect directly to a short-lived presigned URL;
        // trigger via anchor click so the active player tab is never navigated away.
        if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
          const link = document.createElement("a");
          link.href = downloadUrl;
          link.download = video.pdf_name || "document.pdf";
          link.rel = "noopener noreferrer";
          document.body.appendChild(link);
          link.click();
          link.remove();
          return;
        }

        if (handleAuthFailure(res.status)) return;

        if (!res.ok) {
          let detail = "Unable to download PDF. Please try again.";
          try {
            const errJson = await res.json();
            if (typeof errJson?.detail === "string" && errJson.detail.trim()) {
              detail = errJson.detail.trim();
            }
          } catch {
            /* ignore non-JSON error body */
          }
          throw new Error(detail);
        }

        const contentType = (res.headers?.get?.("content-type") || "").toLowerCase();
        if (contentType && !contentType.includes("application/pdf") && !contentType.includes("application/octet-stream")) {
          throw new Error("Unexpected file format received.");
        }

        const blob = await res.blob();
        if (controller.signal.aborted) return;
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = video.pdf_name || "document.pdf";
        document.body.appendChild(link);
        link.click();
        link.remove();

        const timerId = window.setTimeout(() => {
          URL.revokeObjectURL(blobUrl);
        }, 30_000);
        revokeTimersRef.current.push(timerId);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          const message = err instanceof Error ? err.message : "Failed to download PDF.";
          setPdfError(message || "Failed to download PDF.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setDownloadingPdf(false);
        }
      }
    },
    [handleAuthFailure]
  );

  // Client-side filter for folder videos
  const filtered = useMemo(() => {
    let result = videos;
    if (selectedCategory) {
      result = result.filter(
        (v) => (v.category || "").toLowerCase() === selectedCategory.toLowerCase()
      );
    }
    const q = search.trim().toLowerCase();
    if (q) {
      result = result.filter(
        (v) =>
          v.title.toLowerCase().includes(q) ||
          (v.description || "").toLowerCase().includes(q) ||
          (v.category || "").toLowerCase().includes(q) ||
          (v.pdf_name || "").toLowerCase().includes(q) ||
          (v.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    }
    return result;
  }, [search, selectedCategory, videos]);

  const filteredFolders = useMemo(() => {
    const q = folderSearch.trim().toLowerCase();
    return q
      ? folders.filter((f) => f.name.toLowerCase().includes(q))
      : folders;
  }, [folderSearch, folders]);

  const categories = useMemo(
    () => Array.from(new Set(videos.map((v) => v.category).filter(Boolean))) as string[],
    [videos]
  );

  return (
    <DashboardLayout>
      <div className="w-full px-4 md:px-8 py-8">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px] mb-4 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setSelectedFolder(null);
              setSelectedVideo(null);
            }}
            className={`font-medium transition-colors ${selectedFolder
              ? "text-brand-primary hover:underline"
              : "text-foreground font-semibold"
              }`}
          >
            Trainings
          </button>
          {selectedFolder && (
            <>
              <span className="text-muted-foreground">/</span>
              <button
                type="button"
                onClick={() => setSelectedVideo(null)}
                className={`font-medium transition-colors ${selectedVideo
                  ? "text-brand-primary hover:underline"
                  : "text-foreground font-semibold"
                  }`}
              >
                {selectedFolder.name}
              </button>
            </>
          )}
          {selectedVideo && (
            <>
              <span className="text-muted-foreground">/</span>
              <span className="text-foreground font-semibold truncate max-w-[320px]">
                {selectedVideo.title}
              </span>
            </>
          )}
        </nav>

        {/* STEP 1: Folder Selection */}
        {!selectedFolder && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
              <div className="flex items-center gap-3">
                <div>
                  <h1 className="text-[22px] font-bold text-foreground leading-tight">Trainings</h1>
                </div>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  id="training-folders-search"
                  type="text"
                  aria-label="Search trainings"
                  placeholder="Search trainings…"
                  value={folderSearch}
                  onChange={(e) => setFolderSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 text-[13px] bg-card border border-border rounded-xl
                    focus:outline-none focus:ring-2 focus:ring-brand-primary/30 text-foreground placeholder:text-muted-foreground transition-all"
                />
              </div>
            </div>

            {foldersLoading && (
              <div className="flex flex-col items-center justify-center py-24 gap-4">
                <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
                <p className="text-[13px] text-muted-foreground">Loading training folders…</p>
              </div>
            )}

            {foldersError && !foldersLoading && (
              <div className="flex flex-col items-center justify-center py-24 gap-3">
                <div className="w-12 h-12 rounded-2xl bg-destructive/10 flex items-center justify-center">
                  <AlertCircle className="w-6 h-6 text-destructive" />
                </div>
                <p className="text-[14px] font-medium text-foreground">{foldersError}</p>
                <button
                  type="button"
                  onClick={fetchFolders}
                  className="text-[13px] font-semibold text-brand-primary hover:underline flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry
                </button>
              </div>
            )}

            {!foldersLoading && !foldersError && filteredFolders.length === 0 && (
              <div className="flex flex-col items-center justify-center py-24 gap-4">
                <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center">
                  <FolderOpen className="w-8 h-8 text-muted-foreground" />
                </div>
                <div className="text-center">
                  <p className="text-[15px] font-semibold text-foreground mb-1">No training folders found</p>
                  <p className="text-[13px] text-muted-foreground">
                    Training courses will appear here when they become available.
                  </p>
                </div>
              </div>
            )}

            {!foldersLoading && !foldersError && filteredFolders.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {filteredFolders.map((folder) => (
                  <FolderCard key={folder.prefix} folder={folder} onSelect={handleSelectFolder} />
                ))}
              </div>
            )}
          </>
        )}

        {/* STEP 2: Folder Videos & PDFs Grid */}
        {selectedFolder && !selectedVideo && (
          <>
            <div className="mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-[22px] font-bold text-foreground leading-tight">
                  {selectedFolder.name}
                </h1>
                <p className="text-[13px] text-muted-foreground">
                  Select a module to watch the video and access its course PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedFolder(null);
                  setSelectedVideo(null);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-semibold rounded-xl border border-border bg-card hover:border-brand-primary/40 text-foreground transition-all self-start"
              >
                <ArrowLeft className="w-4 h-4" /> Back to Trainings
              </button>
            </div>

            {/* Toolbar */}
            <div className="flex flex-col sm:flex-row gap-3 mb-6">
              <div className="relative max-w-[320px] w-full">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  id="training-videos-search"
                  type="text"
                  aria-label="Search videos"
                  placeholder="Search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-9 py-2.5 text-[13px] bg-card border border-border rounded-xl
                    focus:outline-none focus:ring-2 focus:ring-brand-primary/30 text-foreground placeholder:text-muted-foreground transition-all"
                />
                {search && (
                  <button
                    type="button"
                    id="training-videos-search-clear"
                    aria-label="Clear search"
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {categories.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                  <button
                    type="button"
                    id="training-videos-category-all"
                    aria-pressed={!selectedCategory}
                    onClick={() => setSelectedCategory(null)}
                    className={`px-3 py-2 text-[12px] font-semibold rounded-xl border transition-all whitespace-nowrap
                      ${!selectedCategory
                        ? "bg-brand-primary text-white border-brand-primary"
                        : "bg-card border-border text-muted-foreground hover:border-brand-primary/40"
                      }`}
                  >
                    All
                  </button>
                  {categories.map((cat) => (
                    <button
                      type="button"
                      key={cat}
                      id={`training-videos-cat-${toSafeIdSlug(cat)}`}
                      aria-pressed={selectedCategory === cat}
                      onClick={() => setSelectedCategory(selectedCategory === cat ? null : cat)}
                      className={`px-3 py-2 text-[12px] font-semibold rounded-xl border transition-all whitespace-nowrap
                        ${selectedCategory === cat
                          ? "bg-brand-primary text-white border-brand-primary"
                          : "bg-card border-border text-muted-foreground hover:border-brand-primary/40"
                        }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {!loading && !error && (
              <p className="text-[12px] text-muted-foreground mb-4">
                {filtered.length === 0
                  ? "No videos found."
                  : `Showing ${filtered.length} video${filtered.length !== 1 ? "s" : ""}${selectedCategory ? ` in "${selectedCategory}"` : ""
                  }${search.trim() ? ` matching "${search.trim()}"` : ""}`}
              </p>
            )}

            {loading && (
              <div className="flex flex-col items-center justify-center py-24 gap-4">
                <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
                <p className="text-[13px] text-muted-foreground">Loading videos…</p>
              </div>
            )}

            {error && !loading && (
              <div className="flex flex-col items-center justify-center py-24 gap-3">
                <div className="w-12 h-12 rounded-2xl bg-destructive/10 flex items-center justify-center">
                  <AlertCircle className="w-6 h-6 text-destructive" />
                </div>
                <p className="text-[14px] font-medium text-foreground">{error}</p>
                <button
                  type="button"
                  onClick={() => fetchVideos(selectedFolder.prefix)}
                  className="text-[13px] font-semibold text-brand-primary hover:underline flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry
                </button>
              </div>
            )}

            {!loading && !error && filtered.length === 0 && (
              <div className="flex flex-col items-center justify-center py-24 gap-4">
                <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center">
                  <Video className="w-8 h-8 text-muted-foreground" />
                </div>
                <div className="text-center">
                  <p className="text-[15px] font-semibold text-foreground mb-1">No videos yet</p>
                  <p className="text-[13px] text-muted-foreground">
                    {search.trim() || selectedCategory
                      ? "Try a different search or filter."
                      : "Videos will appear here when available."}
                  </p>
                </div>
                {(search.trim() || selectedCategory) && (
                  <button
                    type="button"
                    id="training-videos-clear-filters"
                    onClick={() => {
                      setSearch("");
                      setSelectedCategory(null);
                    }}
                    className="text-[13px] font-semibold text-brand-primary hover:underline"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}

            {!loading && !error && filtered.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {filtered.map((v) => (
                  <VideoCard key={v.video_id} video={v} onSelect={setSelectedVideo} />
                ))}
              </div>
            )}
          </>
        )}

        {/* STEP 3: Inline Video Player + Respective PDF on Left Side */}
        {selectedFolder && selectedVideo && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <h1 className="text-[22px] font-bold text-foreground leading-tight">
                {selectedVideo.title}
              </h1>
              <button
                type="button"
                onClick={() => setSelectedVideo(null)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-semibold rounded-xl border border-border bg-card hover:border-brand-primary/40 text-foreground transition-all self-start"
              >
                <ArrowLeft className="w-4 h-4" /> Back to {selectedFolder.name}
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Side: Respective PDF & Module Switcher */}
              <div className="lg:col-span-3 space-y-5">
                <div className="bg-card border border-border rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-[14px] font-bold text-foreground flex items-center gap-2">
                      <FileText className="w-4 h-4 text-brand-primary" />
                      Downloads
                    </h2>
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-brand-primary/10 text-brand-primary">
                      {selectedVideo.pdf_url ? 1 : 0}
                    </span>
                  </div>

                  {selectedVideo.pdf_url ? (
                    <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/50 border border-border">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-brand-primary/10 flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4 text-brand-primary" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-foreground truncate">
                            {selectedVideo.pdf_name || "Course Material.pdf"}
                          </p>
                          <p className="text-[11px] text-muted-foreground">PDF file</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(selectedVideo)}
                          disabled={downloadingPdf}
                          aria-label={`Download ${selectedVideo.pdf_name || "PDF"}`}
                          className="p-2 rounded-lg border border-border bg-card hover:border-brand-primary/40 text-muted-foreground hover:text-brand-primary transition-colors disabled:opacity-50"
                        >
                          {downloadingPdf ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Download className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12px] text-muted-foreground">
                      No PDF attached for this video.
                    </p>
                  )}
                  {pdfError && (
                    <p className="mt-2 text-[12px] text-destructive">
                      Failed to download PDF: {pdfError}
                    </p>
                  )}
                </div>

                {/* Course Modules List */}
                <div className="bg-card border border-border rounded-2xl p-4">
                  <h3 className="text-[13px] font-bold text-foreground mb-3 px-1">
                    Videos in {selectedFolder.name}
                  </h3>
                  <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
                    {videos.map((v) => {
                      const isActive = v.video_id === selectedVideo.video_id;
                      return (
                        <button
                          key={v.video_id}
                          type="button"
                          aria-current={isActive ? "true" : undefined}
                          onClick={() => setSelectedVideo(v)}
                          className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 transition-colors ${isActive
                            ? "bg-brand-primary/10 text-brand-primary font-semibold"
                            : "hover:bg-muted text-foreground"
                            }`}
                        >
                          <span className="text-[13px] truncate flex items-center gap-2">
                            <Play className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{v.title}</span>
                          </span>
                          {v.pdf_name && (
                            <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Side: Inline Video Player */}
              <div className="lg:col-span-9 bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
                <S3VideoPlayer
                  key={selectedVideo.video_id}
                  video={selectedVideo}
                  onAuthFailure={handleAuthFailure}
                />
                <div className="px-5 py-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                    <span className="px-2.5 py-0.5 rounded-full bg-muted text-foreground font-medium inline-flex items-center gap-1">
                      <Play className="w-3 h-3" /> Video
                    </span>
                    <span>Trainings / {selectedFolder.name}</span>
                  </div>
                  {selectedVideo.tags && selectedVideo.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedVideo.tags.map((tag) => (
                        <span
                          key={tag}
                          className="px-2.5 py-0.5 bg-brand-primary/10 text-brand-primary text-[11px] font-medium rounded-full"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
