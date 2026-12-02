import { renderHook, act } from "@testing-library/react";
import { useKnowledgebaseService } from "@/hooks/useKnowledgebaseService";
import { http } from "@/lib/http";
import { API_ENDPOINTS } from "@/config/api";

jest.mock("@/lib/http");

const mockedHttp = http as jest.Mocked<typeof http>;

describe("useKnowledgebaseService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => { });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("fetches articles with pagination and search query parameters", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          { article_number: "ART-001", title: "Article One" },
          { id: "legacy-2", title: "Article Two" },
        ],
        count: 2,
        total_pages: 1,
      }),
    } as any);

    const { result } = renderHook(() => useKnowledgebaseService());

    await act(async () => {
      await result.current.fetchArticles({ page: 1, pageSize: 10, search: "mips" });
    });

    expect(mockedHttp.get).toHaveBeenCalledWith(
      `${ API_ENDPOINTS.GET_ALL_ARTICLES }?page=1&page_size=10&search=mips`
    );
    expect(result.current.articles.length).toBe(2);
    expect(result.current.articles[0].id).toBe("ART-001");
    expect(result.current.articles[1].id).toBe("legacy-2");
    expect(result.current.articlesPageMeta.totalItems).toBe(2);
    expect(result.current.hasAccess).toBe(true);
  });

  it("handles 401 Unauthorized status on articles fetch", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({}),
    } as any);

    const { result } = renderHook(() => useKnowledgebaseService());

    await act(async () => {
      await result.current.fetchArticles({ page: 1, pageSize: 10 });
    });

    expect(result.current.hasAccess).toBe(false);
    expect(result.current.error).toBe("Not authenticated");
    expect(result.current.articles.length).toBe(0);

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });

  it("fetches and maps paginated KB documents", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          { view_id: "doc-1", document_number: "DOC-100", title: "User Manual", document_type: "solution" },
          { view_id: "doc-2", title: null, document_type: "reference" },
          { view_id: null }, // filtered out because no view_id
        ],
        count: 2,
        total_pages: 1,
      }),
    } as any);

    const { result } = renderHook(() => useKnowledgebaseService());

    await act(async () => {
      await result.current.fetchDocuments({ page: 1, pageSize: 10 });
    });

    expect(mockedHttp.get).toHaveBeenCalledWith(
      `${ API_ENDPOINTS.KB_DOCUMENTS }?prefer_content_pages=true&page=1&page_size=10`
    );
    expect(result.current.documents).toEqual([
      {
        view_id: "doc-1",
        document_number: "DOC-100",
        title: "User Manual",
        document_type: "solution",
        id: "doc-1",
      },
      {
        view_id: "doc-2",
        title: "Untitled Document",
        document_type: "reference",
        id: "doc-2",
      },
    ]);
    expect(result.current.documentsPageMeta.totalItems).toBe(2);
  });

  it("handles non-401 article errors, superseded document fetches, and document failures", async () => {
    // 1. Non-401 error in fetchArticles (lines 34-35)
    mockedHttp.get.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ message: "Internal server error" }),
    } as any);

    const { result } = renderHook(() => useKnowledgebaseService());
    await act(async () => {
      await result.current.fetchArticles({ page: 1, pageSize: 10 });
    });
    expect(result.current.error).toBe("Internal server error");
    expect(result.current.articles.length).toBe(0);

    const { result: hookResult } = renderHook(() => useKnowledgebaseService());
    const resolveRequests: Array<(response: any) => void> = [];
    mockedHttp.get.mockImplementation(
      () => new Promise((resolve) => resolveRequests.push(resolve))
    );
    let p1: any;
    let p2: any;
    act(() => {
      p1 = hookResult.current.fetchDocuments({ page: 1, pageSize: 10 });
      p2 = hookResult.current.fetchDocuments({ page: 2, pageSize: 10 });
    });

    resolveRequests[0]({
      ok: true,
      json: async () => [{ view_id: "doc-con", title: "Concurrent Doc" }],
    });
    resolveRequests[1]({
      ok: true,
      json: async () => ({
        items: [{ view_id: "doc-latest", title: "Latest Doc" }],
        count: 1,
        total_pages: 1,
      }),
    });

    await act(async () => {
      await Promise.all([p1, p2]);
    });
    expect(hookResult.current.documents).toEqual([
      { view_id: "doc-latest", title: "Latest Doc", id: "doc-latest" },
    ]);

    mockedHttp.get.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ message: "Not Found" }),
    } as any);
    await act(async () => {
      await hookResult.current.fetchDocuments({ page: 1, pageSize: 10 });
    });
    expect(hookResult.current.documents).toEqual([]);
    expect(hookResult.current.error).toBe("Not Found");
  });
});

