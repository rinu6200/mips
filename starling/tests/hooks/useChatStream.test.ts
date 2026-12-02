import { renderHook, act } from "@testing-library/react";
import { useChatStream } from "@/hooks/useChatStream";
import { fetchEventSource } from "@microsoft/fetch-event-source";

jest.mock("@microsoft/fetch-event-source", () => ({
  fetchEventSource: jest.fn(),
}));

const mockedFetchEventSource = fetchEventSource as jest.MockedFunction<typeof fetchEventSource>;

describe("useChatStream", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("throws error when api endpoint option is omitted", () => {
    expect(() => renderHook(() => useChatStream({}))).toThrow(
      "Chat API endpoint is required"
    );
  });

  it("sends message and processes incoming SSE stream chunks", async () => {
    mockedFetchEventSource.mockImplementation(async (url, options: any) => {
      // Simulate onmessage events
      options.onmessage({
        data: JSON.stringify({
          choices: [{ delta: { content: "Hello " } }],
        }),
      });
      options.onmessage({
        data: JSON.stringify({
          choices: [{ delta: { content: "world!" }, finish_reason: "stop" }],
        }),
      });
      options.onmessage({ data: "[DONE]" });
    });

    const { result } = renderHook(() =>
      useChatStream({
        api: "/api/chat/stream",
        getFormContext: () => ({ form: "test" }),
        getFormData: () => ({ key: "val" }),
      })
    );

    expect(result.current.status).toBe("ready");

    await act(async () => {
      await result.current.sendMessage({ text: "Hi there" });
    });

    expect(result.current.messages.length).toBe(2);
    expect(result.current.messages[0]).toMatchObject({
      role: "user",
      content: "Hi there",
    });
    expect(result.current.messages[1]).toMatchObject({
      role: "assistant",
      content: "Hello world!",
    });
    expect(result.current.status).toBe("ready");

    // Test reset
    act(() => {
      result.current.reset();
    });
    expect(result.current.messages.length).toBe(0);
    expect(result.current.status).toBe("ready");
  });

  it("handles empty input or streaming collision gracefully", async () => {
    const { result } = renderHook(() =>
      useChatStream({ api: "/api/chat" })
    );

    await act(async () => {
      await result.current.sendMessage({ text: "   " });
    });

    expect(result.current.messages.length).toBe(0);
    expect(mockedFetchEventSource).not.toHaveBeenCalled();
  });

  it("handles non-200 stream HTTP status in onopen callback", async () => {
    mockedFetchEventSource.mockImplementation(async (url, options: any) => {
      await options.onopen({
        ok: false,
        status: 403,
        text: async () => "Forbidden chat access",
      });
    });

    const { result } = renderHook(() =>
      useChatStream({ api: "/api/chat" })
    );

    await act(async () => {
      await result.current.sendMessage({ text: "Hello" });
    });

    expect(result.current.lastError).toBe("Forbidden chat access");
  });

  it("handles onerror, empty data event, malformed json chunk, and fetch error", async () => {
    const consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // 1. empty data event & malformed json chunk & onerror
    mockedFetchEventSource.mockImplementationOnce(async (url, options: any) => {
      // Empty data event (line 133)
      options.onmessage({ data: "" });

      // Malformed json chunk (lines 158-160)
      options.onmessage({ data: "{not json" });

      // onerror (line 122)
      expect(() => options.onerror(new Error("onerror test"))).toThrow("onerror test");
    });

    const { result } = renderHook(() =>
      useChatStream({ api: "/api/chat" })
    );

    await act(async () => {
      await result.current.sendMessage({ text: "Test chunk" });
    });

    // 2. Network level throw / reject (lines 163-167)
    mockedFetchEventSource.mockRejectedValueOnce(new Error("Network disconnect"));

    await act(async () => {
      await result.current.sendMessage({ text: "Hello again" });
    });

    expect(result.current.lastError).toBe("Network disconnect");

    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });
});

