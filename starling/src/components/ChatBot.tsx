"use client";

import React, { useState, useRef, useEffect } from 'react';
import { Send, X } from 'lucide-react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

import { useChatStream, ChatMessage } from '@/hooks/useChatStream';

// Escape text so code like `#include <stdint.h>` is shown literally instead of parsed as HTML
const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Configure marked with custom renderer for better styling
const renderer = new marked.Renderer();

// Customize code block rendering
renderer.code = ({ text, escaped }: { text: string; escaped?: boolean }) => {
  const code = escaped ? text : escapeHtml(text);
  return `<pre class="p-2 rounded text-xs overflow-x-auto mb-2 font-mono bg-code"><code>${code}</code></pre>`;
};

// Customize inline code rendering
renderer.codespan = ({ text }: { text: string }) => {
  return `<code class="px-1 py-0.5 rounded text-xs font-mono bg-code-inline">${escapeHtml(text)}</code>`;
};

// Render images as links so remote images are never loaded automatically
// (prevents chat content from leaking data through image URLs)
renderer.image = ({ href, text }: { href: string; text: string }) => {
  return `<a href="${escapeHtml(href)}">${escapeHtml(text || href)}</a>`;
};

// Sanitizer config for rendered messages: no inline styles (can overlay the page)
// and no raw <img> tags (same image URL leak as above)
const SANITIZE_CONFIG = {
  USE_PROFILES: { html: true },
  FORBID_ATTR: ['style'],
  FORBID_TAGS: ['img'],
};

marked.setOptions({
  gfm: true, // GitHub Flavored Markdown
  breaks: true, // Convert \n to <br>
  renderer: renderer,
});

// Shared chat state interface
export interface ChatBotState {
  messages: ChatMessage[];
  sendMessage: (message: { text: string }) => Promise<void>;
  status: string;
  input: string;
  setInput: (input: string) => void;
  lastError?: string | null;
}

// Hook to create or use existing chat state
export function useChatBotState(
  externalState: ChatBotState | undefined,
  apiEndpoint: string,
  getFormContext?: () => any,
  getFormData?: () => any
): ChatBotState {
  const [input, setInput] = useState('');

  const chatHook = useChatStream({
    api: apiEndpoint,
    getFormContext,
    getFormData,
  });

  // If external state is provided, use it; otherwise use internal state
  if (externalState) {
    return externalState;
  }

  return {
    messages: chatHook.messages,
    sendMessage: chatHook.sendMessage,
    status: chatHook.status,
    input,
    setInput,
    lastError: chatHook.lastError,
  };
}

interface ChatBotProps {
  apiEndpoint: string;
  title?: string;
  subtitle?: string;
  placeholder?: string;
  onClose?: () => void;
  chatState?: ChatBotState;
  getFormContext?: () => any;
  getFormData?: () => any;
}

export default function ChatBot({
  apiEndpoint,
  title = "Assistant",
  subtitle = "Ask me anything",
  placeholder = "Ask a question...",
  onClose,
  chatState,
  getFormContext,
  getFormData
}: ChatBotProps) {
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  // Use shared or internal chat state
  const { messages, sendMessage, status, input, setInput, lastError } = useChatBotState(chatState, apiEndpoint, getFormContext, getFormData);

  // Auto-scroll to latest message within chat container only
  useEffect(() => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  }, [messages]);

  return (
    <div className="flex flex-col h-full bg-card text-foreground">
      <style dangerouslySetInnerHTML={{
        __html: `
        /* Map typography colors to theme tokens so markdown follows light/dark mode */
        .chat-markdown {
          --tw-prose-body: var(--foreground);
          --tw-prose-headings: var(--foreground);
          --tw-prose-bold: var(--foreground);
          --tw-prose-links: #FF6012;
          --tw-prose-bullets: var(--muted-foreground);
          --tw-prose-counters: var(--muted-foreground);
          --tw-prose-quotes: var(--muted-foreground);
          --tw-prose-quote-borders: var(--border);
          --tw-prose-hr: var(--border);
          --tw-prose-code: var(--foreground);
          --tw-prose-pre-code: var(--foreground);
          --tw-prose-pre-bg: var(--card);
          --tw-prose-th-borders: var(--border);
          --tw-prose-td-borders: var(--border);
          color: var(--foreground);
          line-height: 1.5;
        }
        .chat-markdown > :first-child {
          margin-top: 0;
        }
        .chat-markdown > :last-child {
          margin-bottom: 0;
        }
        .chat-markdown p {
          margin: 0 0 0.5rem;
        }
        .chat-markdown h1,
        .chat-markdown h2,
        .chat-markdown h3 {
          font-weight: 600;
          margin: 0.75rem 0 0.25rem;
        }
        .chat-markdown h1 {
          font-size: 1rem;
        }
        .chat-markdown h2 {
          font-size: 0.9375rem;
        }
        .chat-markdown h3 {
          font-size: 0.875rem;
        }
        .chat-markdown strong {
          font-weight: 600;
        }
        .chat-markdown a {
          text-decoration: underline;
        }
        .chat-markdown ul,
        .chat-markdown ol {
          padding-left: 1.25rem;
          margin: 0 0 0.5rem;
        }
        .chat-markdown ul {
          list-style-type: disc;
        }
        .chat-markdown ol {
          list-style-type: decimal;
        }
        .chat-markdown li {
          margin: 0 0 0.25rem;
          padding-left: 0;
        }
        .chat-markdown li > ul,
        .chat-markdown li > ol {
          margin: 0.25rem 0 0;
        }
        .chat-markdown .bg-code,
        .chat-markdown .bg-code-inline {
          background-color: var(--card);
          border: 1px solid var(--border);
          color: var(--foreground);
        }
        .chat-markdown code::before,
        .chat-markdown code::after {
          content: none;
        }
        .chat-markdown pre {
          margin: 0 0 0.5rem;
        }
        .chat-markdown table {
          width: 100%;
          font-size: 0.75rem;
          border-collapse: collapse;
          margin: 0 0 0.5rem;
          border: 1px solid var(--border);
        }
        .chat-markdown thead {
          background-color: var(--card);
        }
        .chat-markdown th,
        .chat-markdown td {
          padding: 0.375rem 0.5rem;
          text-align: left;
          border: 1px solid var(--border);
        }
        .chat-markdown th {
          font-weight: 600;
        }
        .chat-markdown blockquote {
          border-left: 2px solid var(--border);
          padding-left: 0.5rem;
          color: var(--muted-foreground);
          font-style: normal;
          margin: 0.5rem 0;
        }
        .chat-markdown blockquote > :last-child,
        .chat-markdown li > :last-child,
        .chat-markdown td > :last-child,
        .chat-markdown th > :last-child {
          margin-bottom: 0;
        }
        .chat-markdown blockquote p::before,
        .chat-markdown blockquote p::after {
          content: none;
        }
        .chat-markdown hr {
          margin: 0.75rem 0;
        }
      `}} />
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/50">
        <div>
          <h3 className="font-semibold text-foreground">{title}</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close chat"
            className="rounded p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Messages */}
      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="text-center text-muted-foreground text-sm pt-8">
            <p className="font-medium mb-2">👋 Hello!</p>
            <p>{subtitle}</p>
          </div>
        )}

        {messages.map(message => {
          const isEmptyAssistantMessage = message.role === 'assistant' && !message.content.trim();
          if (isEmptyAssistantMessage) {
            return null;
          }
          return (
            <div
              key={message.id}
              className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] min-w-0 px-4 py-2 rounded-lg border text-foreground ${message.role === 'user'
                  ? 'bg-brand-primary/10 border-brand-primary/20 rounded-br-none'
                  : 'bg-muted border-border rounded-bl-none'
                  }`}
              >
                <div
                  className="chat-markdown text-sm prose prose-sm max-w-none break-words"
                  dangerouslySetInnerHTML={{
                    __html: DOMPurify.sanitize(marked.parse(message.content) as string, SANITIZE_CONFIG)
                  }}
                />
              </div>
            </div>
          );
        })}

        {(status === 'submitted' || status === 'streaming') && (
          <div className="flex justify-start">
            <div className="bg-muted border border-border px-4 py-3 rounded-lg rounded-bl-none">
              <div className="flex space-x-2">
                <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce"></div>
                <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce delay-100"></div>
                <div className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce delay-200"></div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      {lastError && (
        <div className="px-4 pb-2 text-xs text-destructive">
          {lastError}
        </div>
      )}
      <div className="p-4 border-t border-border">
        <form
          onSubmit={e => {
            e.preventDefault();
            if (input.trim()) {
              sendMessage({ text: input });
              setInput('');
            }
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder={placeholder}
            disabled={status !== 'ready'}
            className="flex-1 px-3 py-2 border border-border rounded-lg bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-brand-primary text-sm disabled:bg-muted disabled:text-muted-foreground"
          />
          <button
            type="submit"
            disabled={status !== 'ready' || !input.trim()}
            className="px-3 py-2 bg-brand-primary text-white rounded-lg hover:opacity-90 disabled:opacity-40 transition"
          >
            <Send size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}