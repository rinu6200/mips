import { useCallback, useMemo, useRef, useState } from "react";

import { fetchEventSource } from "@microsoft/fetch-event-source";

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
}

export type ChatStatus = "ready" | "submitted" | "streaming" | "error";

export interface SendMessageInput {
  text: string;
}

export interface UseChatStreamOptions {
  api?: string;
  headers?: Record<string, string>;
  getFormContext?: () => any;
  getFormData?: () => any;
}

export interface UseChatStreamResponse {
  messages: ChatMessage[];
  status: ChatStatus;
  lastError: string | null;
  sendMessage: (input: SendMessageInput) => Promise<void>;
  reset: () => void;
}

export function useChatStream(options: UseChatStreamOptions = {}): UseChatStreamResponse {
  const [messages, setMessagesState] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<ChatStatus>("ready");
  const [lastError, setLastError] = useState<string | null>(null);

  const messagesRef = useRef<ChatMessage[]>([]);

  const setMessages = useCallback(
    (updater: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => {
      setMessagesState((prev) => {
        const next = typeof updater === "function" ? (updater as (prev: ChatMessage[]) => ChatMessage[])(prev) : updater;
        messagesRef.current = next;
        return next;
      });
    },
    [],
  );

  const apiEndpoint = useMemo(() => {
    if (options.api) {
      return options.api;
    }
    // If no API endpoint is provided, throw an error as there's no default
    throw new Error("Chat API endpoint is required");
  }, [options.api]);

  const reset = useCallback(() => {
    setMessages([]);
    setStatus("ready");
    setLastError(null);
  }, []);

  const sendMessage = useCallback(
    async ({ text }: SendMessageInput) => {
      const trimmed = text.trim();
      if (!trimmed || status === "submitted" || status === "streaming") {
        return;
      }

      setLastError(null);

      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: "user",
        content: trimmed,
      };

      setMessages((prev) => [...prev, userMessage]);
      setStatus("submitted");

      const history = [...messagesRef.current, userMessage];

      const payload: any = {
        messages: history.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      };

      // Include form context and data if provided (get fresh values)
      if (options.getFormContext) {
        payload.formContext = options.getFormContext();
      }
      if (options.getFormData) {
        payload.formData = options.getFormData();
      }

      const abortController = new AbortController();

      const assistantMessage: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: "assistant",
        content: "",
      };

      try {
        setMessages((prev) => [...prev, assistantMessage]);
        setStatus("streaming");

        await fetchEventSource(apiEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...options.headers,
          },
          body: JSON.stringify(payload),
          signal: abortController.signal,
          onerror(err) {
            throw err;
          },
          async onopen(response) {
            if (!response.ok) {
              const errorText = await response.text();
              setLastError(errorText || `Chat request failed with status ${response.status}`);
              abortController.abort();
            }
          },
          onmessage(event) {
            if (!event.data) {
              return;
            }
            if (event.data === "[DONE]") {
              abortController.abort();
              return;
            }

            try {
              const parsed = JSON.parse(event.data);
              const choice = parsed?.choices?.[0];
              const delta = choice?.delta ?? {};

              if (typeof delta.content === "string" && delta.content.length > 0) {
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantMessage.id
                      ? { ...msg, content: msg.content + delta.content }
                      : msg,
                  ),
                );
              }

              if (choice?.finish_reason) {
                abortController.abort();
              }
            } catch (err) {
              console.warn("Failed to parse chat stream chunk", err);
            }
          },
        });
      } catch (error) {
        if (!abortController.signal.aborted) {
          console.error("Chat streaming failed", error);
          setLastError(error instanceof Error ? error.message : "Unexpected chat error");
        }
      } finally {
        setStatus("ready");
      }
    },
    [apiEndpoint, options.headers, setMessages, status],
  );

  return {
    messages,
    status,
    lastError,
    sendMessage,
    reset,
  };
}
