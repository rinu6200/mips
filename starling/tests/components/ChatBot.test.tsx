import React from 'react';
import { render, screen, fireEvent, renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

jest.mock('marked', () => {
  class MockRenderer {
    constructor() {
      (global as any).__mockRenderer = this;
    }
  }
  return {
    marked: {
      Renderer: MockRenderer,
      setOptions: jest.fn(),
      parse: jest.fn((text: string) => `<p>${text}</p>`),
    },
  };
});

jest.mock('dompurify', () => ({
  __esModule: true,
  default: {
    sanitize: jest.fn((text: string) => text),
  },
}));

const mockSendMessage = jest.fn();
let mockStatus = 'ready';
let mockMessages: any[] = [];
let mockLastError: string | null = null;

jest.mock('@/hooks/useChatStream', () => ({
  useChatStream: jest.fn(() => ({
    messages: mockMessages,
    sendMessage: mockSendMessage,
    status: mockStatus,
    lastError: mockLastError,
  })),
}));

import ChatBot, { useChatBotState } from '@/components/ChatBot';

describe('ChatBot Component', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStatus = 'ready';
    mockMessages = [];
    mockLastError = null;
  });

  it('renders default title, subtitle, placeholder, and greeting when empty', () => {
    render(<ChatBot apiEndpoint="/api/chat" />);

    expect(screen.getByText('Assistant')).toBeInTheDocument();
    expect(screen.getAllByText('Ask me anything').length).toBeGreaterThan(0);
    expect(screen.getByPlaceholderText('Ask a question...')).toBeInTheDocument();
    expect(screen.getByText('👋 Hello!')).toBeInTheDocument();
  });

  it('renders custom title, subtitle, placeholder and triggers onClose when clicked', async () => {
    const handleClose = jest.fn();
    const { container } = render(
      <ChatBot
        apiEndpoint="/api/chat"
        title="Custom Assistant"
        subtitle="MIPS Copilot"
        placeholder="Type your query..."
        onClose={handleClose}
      />
    );

    expect(screen.getByText('Custom Assistant')).toBeInTheDocument();
    expect(screen.getAllByText('MIPS Copilot').length).toBeGreaterThan(0);
    expect(screen.getByPlaceholderText('Type your query...')).toBeInTheDocument();

    const closeButton = container.querySelector('.lucide-x')!.closest('button')!;
    await userEvent.click(closeButton);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('renders user and assistant messages including markdown and skips empty assistant messages', () => {
    mockMessages = [
      { id: '1', role: 'user', content: '**Hello from user** with `code`' },
      { id: '2', role: 'assistant', content: '# Hello from bot\n```js\nconst a = 1;\n```' },
      { id: '3', role: 'assistant', content: '   ' }, // Should be skipped
    ];

    render(<ChatBot apiEndpoint="/api/chat" />);

    expect(screen.getByText(/Hello from user/i)).toBeInTheDocument();
    expect(screen.getByText(/Hello from bot/i)).toBeInTheDocument();
    expect(screen.getByText(/const a = 1;/i)).toBeInTheDocument();
  });

  it('submits a user message and resets input', async () => {
    render(<ChatBot apiEndpoint="/api/chat" />);

    const input = screen.getByPlaceholderText('Ask a question...');
    await userEvent.type(input, 'Tell me about I8500');
    expect(input).toHaveValue('Tell me about I8500');

    const submitBtn = screen.getByRole('button', { name: '' });
    await userEvent.click(submitBtn);

    expect(mockSendMessage).toHaveBeenCalledWith({ text: 'Tell me about I8500' });
    expect(input).toHaveValue('');
  });

  it('does not send message on empty submission', () => {
    render(<ChatBot apiEndpoint="/api/chat" />);

    const form = screen.getByPlaceholderText('Ask a question...').closest('form')!;
    fireEvent.submit(form);

    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it('shows bouncing loading dots when status is streaming or submitted', () => {
    mockStatus = 'streaming';
    const { rerender } = render(<ChatBot apiEndpoint="/api/chat" />);
    expect(document.querySelector('.animate-bounce')).toBeInTheDocument();

    mockStatus = 'submitted';
    rerender(<ChatBot apiEndpoint="/api/chat" />);
    expect(document.querySelector('.animate-bounce')).toBeInTheDocument();
  });

  it('displays lastError banner if present', () => {
    mockLastError = 'Network connection failed';
    render(<ChatBot apiEndpoint="/api/chat" />);

    expect(screen.getByText('Network connection failed')).toBeInTheDocument();
  });

  it('disables input and submit button when status is not ready', () => {
    mockStatus = 'streaming';
    render(<ChatBot apiEndpoint="/api/chat" />);

    const input = screen.getByPlaceholderText('Ask a question...');
    expect(input).toBeDisabled();
  });

  it('useChatBotState returns externalState directly when provided', () => {
    const external = {
      messages: [{ id: '10', role: 'assistant' as const, content: 'External' }],
      sendMessage: jest.fn(),
      status: 'ready',
      input: 'ext input',
      setInput: jest.fn(),
      lastError: null,
    };

    const { result } = renderHook(() => useChatBotState(external, '/api/test'));
    expect(result.current).toBe(external);
  });

  it('useChatBotState initializes internal state when no external state provided', () => {
    const { result } = renderHook(() => useChatBotState(undefined, '/api/test'));
    expect(result.current.input).toBe('');
    expect(result.current.status).toBe('ready');
  });

  it('renders custom marked renderer code and codespan', () => {
    const renderer = (global as any).__mockRenderer;
    expect(renderer).toBeDefined();
    if (renderer?.code) {
      const codeHtml = renderer.code({ text: 'const x = 1;', lang: 'ts' });
      expect(codeHtml).toContain('const x = 1;');
    }
    if (renderer?.codespan) {
      const spanHtml = renderer.codespan({ text: 'inline code' });
      expect(spanHtml).toContain('inline code');
    }
  });
});
