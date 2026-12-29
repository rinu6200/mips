import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import TrainingVideosPage from "../TrainingVideosPage";

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: jest.fn(),
  }),
}));

jest.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dashboard-layout">{children}</div>
  ),
}));

const mockFolders = [
  { name: "ASIP Designer CPH", prefix: "ASIP Designer CPH/" },
  { name: "Asip-Designer-Training-2608", prefix: "Asip-Designer-Training-2608/" },
];

const mockVideos = [
  {
    video_id: "vid-1",
    title: "Arc EM Model",
    description: "Overview of Arc EM Model architecture and setup",
    video_source: "s3",
    thumbnail_url: "",
    stream_url: "/api/video-hub/videos/vid-1/stream",
    pdf_name: "01_Intro.pdf",
    pdf_url: "/api/video-hub/videos/vid-1/pdf",
    tags: ["arc", "model"],
    category: "Training",
    created_at: "2026-10-11T12:00:00Z",
    is_active: true,
  },
  {
    video_id: "vid-2",
    title: "Key Management IDE",
    description: "Security key management and configuration",
    video_source: "s3",
    thumbnail_url: "https://example.com/thumb.jpg",
    stream_url: "/api/video-hub/videos/vid-2/stream",
    pdf_name: null,
    pdf_url: null,
    tags: ["security", "cxl"],
    category: "Security",
    created_at: "2026-10-12T15:30:00Z",
    is_active: true,
  },
];

function mockFetchHandlers(videos = mockVideos) {
  return jest.fn().mockImplementation((url: string) => {
    if (url.includes("/api/video-hub/folders")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ folders: mockFolders, total: mockFolders.length }),
      });
    }
    if (url.includes("/api/video-hub/videos/vid-1/stream-url")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ stream_url: "/api/video-hub/videos/vid-1/stream", video_id: "vid-1" }),
      });
    }
    if (url.includes("/api/video-hub/videos/vid-1/watch")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ status: "recorded", event_id: "evt-1" }),
      });
    }
    if (url.includes("/api/video-hub/videos/vid-1/pdf")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/pdf" }),
        blob: async () => new Blob(["%PDF-1.4"], { type: "application/pdf" }),
      });
    }
    if (url.includes("/api/video-hub/videos")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ videos, total: videos.length }),
      });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
  });
}

describe("TrainingVideosPage", () => {
  const originalFetch = global.fetch;
  let anchorClickSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    anchorClickSpy = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => { });
    (global as any).IntersectionObserver = jest.fn((cb: IntersectionObserverCallback) => ({
      observe: () => cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver),
      disconnect: jest.fn(),
      unobserve: jest.fn(),
      takeRecords: () => [],
      root: null,
      rootMargin: "",
      thresholds: [],
    }));
  });

  afterEach(() => {
    anchorClickSpy.mockRestore();
    global.fetch = originalFetch;
  });

  it("renders loading state initially while fetching folders", () => {
    global.fetch = jest.fn(() => new Promise(() => { })) as any;
    render(<TrainingVideosPage />);
    expect(screen.getByText("Loading training folders…")).toBeInTheDocument();
  });

  it("renders error state when fetching folders fails and allows retry", async () => {
    global.fetch = jest.fn().mockRejectedValueOnce(new Error("Network error"));
    render(<TrainingVideosPage />);

    expect(
      await screen.findByText("Failed to load training folders. Please try again later.")
    ).toBeInTheDocument();

    global.fetch = mockFetchHandlers() as any;
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    expect(await screen.findByRole("heading", { level: 3, name: "Asip-Designer-Training-2608" })).toBeInTheDocument();
  });

  it("redirects on 401 and 403 responses", async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, status: 401 }) as any;
    const { unmount } = render(<TrainingVideosPage />);
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/login?returnUrl=%2Fknowledge-base%2Ftraining-videos");
    });
    unmount();

    mockReplace.mockClear();
    global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, status: 403 }) as any;
    render(<TrainingVideosPage />);
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/unauthorized?reason=training_videos");
    });
  });

  it("filters folders, navigates to folder videos, and filters videos (including trimmed search)", async () => {
    global.fetch = mockFetchHandlers() as any;
    render(<TrainingVideosPage />);

    const folderHeading = await screen.findByRole("heading", {
      level: 3,
      name: "Asip-Designer-Training-2608",
    });
    expect(screen.getByRole("heading", { level: 3, name: "ASIP Designer CPH" })).toBeInTheDocument();

    // Folder search
    const folderSearch = screen.getByLabelText("Search trainings");
    fireEvent.change(folderSearch, { target: { value: "2608" } });
    expect(screen.queryByRole("heading", { level: 3, name: "ASIP Designer CPH" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Asip-Designer-Training-2608" })).toBeInTheDocument();

    fireEvent.click(folderHeading);

    expect(await screen.findByText("Arc EM Model")).toBeInTheDocument();
    expect(screen.getByText("Key Management IDE")).toBeInTheDocument();
    expect(screen.getByText("01_Intro.pdf")).toBeInTheDocument();

    // Video thumbnail uses #t=0.001 once visible via IntersectionObserver
    await waitFor(() => {
      const videoThumb = screen.getByTestId("video-thumb-vid-1") as HTMLVideoElement;
      expect(videoThumb.getAttribute("src")).toBe("/api/video-hub/videos/vid-1/stream#t=0.001");
    });

    // Search with trailing whitespace & category filtering
    const searchInput = screen.getByPlaceholderText(
      "Search"
    );
    fireEvent.change(searchInput, { target: { value: "  Security  " } });
    expect(screen.getByText("Key Management IDE")).toBeInTheDocument();
    expect(screen.queryByText("Arc EM Model")).not.toBeInTheDocument();

    fireEvent.click(document.getElementById("training-videos-search-clear")!);
    expect(screen.getByText("Arc EM Model")).toBeInTheDocument();

    fireEvent.click(document.getElementById("training-videos-cat-training")!);
    expect(screen.getByText("Arc EM Model")).toBeInTheDocument();
    expect(screen.queryByText("Key Management IDE")).not.toBeInTheDocument();
  });

  it("opens inline video player, handles video error retry, downloads PDF, switches sidebar videos, and navigates back", async () => {
    global.fetch = mockFetchHandlers() as any;
    render(<TrainingVideosPage />);

    const folderHeading = await screen.findByRole("heading", {
      level: 3,
      name: "Asip-Designer-Training-2608",
    });
    fireEvent.click(folderHeading);

    const videoCard = await screen.findByRole("button", { name: /Arc EM Model/i });
    fireEvent.click(videoCard);

    // Step 3: inline player and left-side PDF Downloads card
    expect(
      await screen.findByRole("heading", { level: 1, name: "Arc EM Model" })
    ).toBeInTheDocument();
    expect(screen.getByText("Downloads")).toBeInTheDocument();
    const downloadBtn = screen.getByLabelText("Download 01_Intro.pdf");
    expect(downloadBtn).toBeInTheDocument();

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => "blob:mock-pdf");
    URL.revokeObjectURL = jest.fn();

    fireEvent.click(downloadBtn);
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/video-hub/videos/vid-1/pdf?download=1",
        expect.objectContaining({ credentials: "include" })
      );
      expect(URL.createObjectURL).toHaveBeenCalled();
    });

    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;

    await waitFor(() => {
      const videoEl = document.getElementById("video-player-vid-1") as HTMLVideoElement;
      expect(videoEl).toBeInTheDocument();
      expect(videoEl.getAttribute("src")).toBe("/api/video-hub/videos/vid-1/stream");
      fireEvent.play(videoEl);
    });

    expect(global.fetch).toHaveBeenCalledWith(
      "/api/video-hub/videos/vid-1/watch",
      expect.objectContaining({ method: "POST" })
    );

    // Video stream error shows Retry button and retries via /stream-url
    const videoEl = document.getElementById("video-player-vid-1") as HTMLVideoElement;
    fireEvent.error(videoEl);
    expect(await screen.findByText("Could not play video. Please try again.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/video-hub/videos/vid-1/stream-url",
        expect.objectContaining({ credentials: "include" })
      );
    });

    // Switch to second video via sidebar (which has no PDF)
    fireEvent.click(screen.getByRole("button", { name: /Key Management IDE/i }));
    expect(await screen.findByRole("heading", { level: 1, name: "Key Management IDE" })).toBeInTheDocument();
    expect(screen.getByText("No PDF attached for this video.")).toBeInTheDocument();

    // Back to folder videos
    fireEvent.click(
      screen.getByRole("button", { name: /Back to Asip-Designer-Training-2608/i })
    );
    expect(await screen.findByRole("button", { name: /Arc EM Model/i })).toBeInTheDocument();

    // Back to folders
    fireEvent.click(screen.getByRole("button", { name: /Back to Trainings/i }));
    expect(
      await screen.findByRole("heading", { level: 3, name: "Asip-Designer-Training-2608" })
    ).toBeInTheDocument();
  });

  it("handles PDF download error gracefully without rendering [object Object]", async () => {
    const baseHandler = mockFetchHandlers();
    global.fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
      if (url.includes("/api/video-hub/videos/vid-1/pdf")) {
        return Promise.resolve({
          ok: false,
          status: 422,
          json: async () => ({ detail: [{ msg: "validation error" }] }),
        });
      }
      return baseHandler(url, opts);
    }) as any;

    render(<TrainingVideosPage />);
    fireEvent.click(await screen.findByRole("heading", { level: 3, name: "Asip-Designer-Training-2608" }));
    fireEvent.click(await screen.findByRole("button", { name: /Arc EM Model/i }));
    fireEvent.click(screen.getByLabelText("Download 01_Intro.pdf"));

    expect(await screen.findByText(/Unable to download PDF/i)).toBeInTheDocument();
    expect(screen.queryByText(/\[object Object\]/)).not.toBeInTheDocument();
  });
});
