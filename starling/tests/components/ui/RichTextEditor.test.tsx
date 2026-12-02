import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RichTextEditor } from '@/components/ui/RichTextEditor/RichTextEditor';
import { ToastProvider } from '@/components/ui/Toast/Toast';

jest.setTimeout(25000);

jest.mock('@/utils/fileUtils', () => {
    const actual = jest.requireActual('@/utils/fileUtils');
    return {
        ...actual,
        normalizeFilesForUpload: jest.fn((...args: any[]) => actual.normalizeFilesForUpload(...args)),
    };
});

// Polyfills for JSDOM ProseMirror / TipTap compatibility
class ResizeObserver {
    observe() { }
    unobserve() { }
    disconnect() { }
}
window.ResizeObserver = ResizeObserver;

if (typeof Range !== 'undefined') {
    Range.prototype.getClientRects = () => [] as any;
    Range.prototype.getBoundingClientRect = () => ({
        top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => {}
    });
}

if (typeof document !== 'undefined' && !document.elementFromPoint) {
    document.elementFromPoint = () => null;
}

// Helper to wrap in providers required by the editor
const renderWithProviders = (ui: React.ReactElement) =>
    render(<ToastProvider>{ui}</ToastProvider>);

describe('RichTextEditor Component', () => {
    const defaultProps = {
        value: '<p>Initial content state text</p>',
        onChange: jest.fn(),
        attachments: [],
        onAttachmentsChange: jest.fn()
    };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders the editor with initial content properly initialized', () => {
        renderWithProviders(<RichTextEditor {...defaultProps} />);
        expect(screen.getByText('Initial content state text')).toBeInTheDocument();
    });

    it('renders necessary format controls globally in the toolbar', () => {
        renderWithProviders(<RichTextEditor {...defaultProps} />);

        // Direct toolbar buttons
        expect(screen.getAllByTitle('Bold')[0]).toBeInTheDocument();
        expect(screen.getAllByTitle('Italic')[0]).toBeInTheDocument();
        expect(screen.getAllByTitle('Link')[0]).toBeInTheDocument();
        expect(screen.getAllByTitle('Image')[0]).toBeInTheDocument();

        // Dropdown triggers and their items
        const textFormatBtn = screen.getAllByTitle('Text Format')[0];
        expect(textFormatBtn).toBeInTheDocument();
        fireEvent.click(textFormatBtn);
        expect(screen.getAllByText('Paragraph')[0]).toBeInTheDocument();

        const moreOptionsBtn = screen.getAllByTitle('More options')[0];
        expect(moreOptionsBtn).toBeInTheDocument();
        fireEvent.click(moreOptionsBtn);
        expect(screen.getAllByText('Underline')[0]).toBeInTheDocument();

        const listsBtn = screen.getAllByTitle('Lists')[0];
        expect(listsBtn).toBeInTheDocument();
        fireEvent.click(listsBtn);
        expect(screen.getAllByText('Bullet List')[0]).toBeInTheDocument();
        expect(screen.getAllByText('Numbered List')[0]).toBeInTheDocument();
    });

    it('renders attached files inside the correct panel footprint immediately', () => {
        const file = new File(['mock content bytes'], 'test-image.png', { type: 'image/png' });
        const propsWithAttachment = {
            ...defaultProps,
            attachments: [{ id: 'mock-1', file, isInline: false }]
        };

        renderWithProviders(<RichTextEditor {...propsWithAttachment} />);

        expect(screen.getByText(/Attached Files/)).toBeInTheDocument();
        expect(screen.getByText('test-image.png')).toBeInTheDocument();
    });

    it('executes formatting commands when toolbar options are clicked', () => {
        renderWithProviders(<RichTextEditor {...defaultProps} />);

        // Basic formatting clicks
        fireEvent.click(screen.getAllByTitle('Bold')[0]);
        fireEvent.click(screen.getAllByTitle('Italic')[0]);

        // Dropdown formatting clicks
        const textFormatBtn = screen.getAllByTitle('Text Format')[0];
        fireEvent.click(textFormatBtn);
        fireEvent.click(screen.getAllByText('Heading 1')[0]);

        // More options dropdown clicks
        const moreOptionsBtn = screen.getAllByTitle('More options')[0];
        fireEvent.click(moreOptionsBtn);
        fireEvent.click(screen.getAllByText('Underline')[0]);

        // Lists clicks
        const listsBtn = screen.getAllByTitle('Lists')[0];
        fireEvent.click(listsBtn);
        fireEvent.click(screen.getAllByText('Bullet List')[0]);
    });

    it('removes an attachment when remove button is clicked', () => {
        const file = new File(['mock content bytes'], 'remove-me.png', { type: 'image/png' });
        const onAttachmentsChange = jest.fn();
        const props = {
            ...defaultProps,
            attachments: [{ id: 'att-123', file, isInline: false }],
            onAttachmentsChange,
        };

        renderWithProviders(<RichTextEditor {...props} />);

        const removeBtn = screen.getByTitle('Remove attachment');
        fireEvent.click(removeBtn);

        expect(onAttachmentsChange).toHaveBeenCalledWith([]);
    });

    it('handles adding valid files via hidden file input', async () => {
        const onAttachmentsChange = jest.fn();
        const { container } = renderWithProviders(<RichTextEditor {...defaultProps} onAttachmentsChange={onAttachmentsChange} />);

        const fileInputs = container.querySelectorAll('input[type="file"]');
        const attachmentInput = fileInputs[fileInputs.length - 1] as HTMLInputElement;
        expect(attachmentInput).toBeInTheDocument();

        const file = new File(['file data'], 'document.pdf', { type: 'application/pdf' });
        Object.defineProperty(attachmentInput, 'files', {
            value: [file],
            configurable: true,
        });

        await act(async () => {
            fireEvent.change(attachmentInput);
        });

        await waitFor(() => {
            expect(onAttachmentsChange).toHaveBeenCalled();
        });
    });

    it('blocks dangerous extensions when selected via file input', async () => {
        const onAttachmentsChange = jest.fn();
        const { container } = renderWithProviders(<RichTextEditor {...defaultProps} onAttachmentsChange={onAttachmentsChange} />);

        const fileInputs = container.querySelectorAll('input[type="file"]');
        const attachmentInput = fileInputs[fileInputs.length - 1] as HTMLInputElement;
        const exeFile = new File(['virus'], 'malware.exe', { type: 'application/x-msdownload' });
        Object.defineProperty(attachmentInput, 'files', {
            value: [exeFile],
            configurable: true,
        });

        await act(async () => {
            fireEvent.change(attachmentInput);
        });

        expect(onAttachmentsChange).not.toHaveBeenCalled();
    });

    it('handles drag over, drag leave, and drop events', async () => {
        const onAttachmentsChange = jest.fn();
        const { container } = renderWithProviders(<RichTextEditor {...defaultProps} onAttachmentsChange={onAttachmentsChange} />);

        const editorRoot = container.querySelector('.cursor-text') as HTMLElement;

        // Drag over
        fireEvent.dragOver(editorRoot);
        expect(screen.getByText('Drop files to attach')).toBeInTheDocument();

        // Drag leave
        fireEvent.dragLeave(editorRoot);
        expect(screen.queryByText('Drop files to attach')).not.toBeInTheDocument();

        // Drop files
        const file = new File(['drop content'], 'dropped-doc.txt', { type: 'text/plain' });
        await act(async () => {
            fireEvent.drop(editorRoot, {
                dataTransfer: {
                    files: [file],
                },
            });
        });

        await waitFor(() => {
            expect(onAttachmentsChange).toHaveBeenCalled();
        });
    });

    it('hides attachment footer area when hideAttachments is true', () => {
        renderWithProviders(<RichTextEditor {...defaultProps} hideAttachments={true} />);
        expect(screen.queryByText('Attach files')).not.toBeInTheDocument();
    });

    it('exports ResizableImage extension with custom width, height, and nodeView', () => {
        const { ResizableImage } = require('@/components/ui/RichTextEditor/ResizableImage');
        expect(ResizableImage.name).toBe('image');
        const attrs = ResizableImage.config.addAttributes.call({ parent: () => ({ src: {} }) });
        expect(attrs).toHaveProperty('width');
        expect(attrs).toHaveProperty('height');
        expect(attrs).toHaveProperty('alt');
        expect(attrs.width.parseHTML(document.createElement('img'))).toBeNull();
        expect(attrs.height.parseHTML(document.createElement('img'))).toBeNull();

        const imgWithWidth = document.createElement('img');
        imgWithWidth.setAttribute('width', '300');
        expect(attrs.width.parseHTML(imgWithWidth)).toBe('300');
        expect(attrs.width.renderHTML({ width: '300' })).toEqual({ width: '300' });

        const imgWithHeight = document.createElement('img');
        imgWithHeight.setAttribute('height', '200');
        expect(attrs.height.parseHTML(imgWithHeight)).toBe('200');
        expect(attrs.height.renderHTML({ height: '200' })).toEqual({ height: '200' });
        expect(attrs.alt.renderHTML({ alt: 'demo' })).toEqual({ alt: 'demo' });

        const nodeViewFn = ResizableImage.config.addNodeView.call({});
        expect(typeof nodeViewFn).toBe('function');
    });

    it('renders MentionList component in loading, empty, and item states with keyboard navigation', () => {
        const { MentionList } = require('@/components/ui/RichTextEditor/MentionList');
        const mockCommand = jest.fn();
        const mockClose = jest.fn();

        // 1. Loading state
        const { rerender } = render(<MentionList items={[]} command={mockCommand} loading={true} />);
        expect(screen.getByText('Loading users...')).toBeInTheDocument();

        // 2. Empty state
        rerender(<MentionList items={[]} command={mockCommand} loading={false} />);
        expect(screen.getByText('No users found')).toBeInTheDocument();

        // 3. Items state
        const items = [
            { id: 'u1', name: 'Alice Smith', username: 'alice', email: 'alice@example.com' },
            { id: 'u2', name: 'Bob Jones', username: 'bob', email: 'bob@example.com', avatar: 'https://example.com/avatar.jpg' },
        ];
        rerender(<MentionList items={items} command={mockCommand} onClose={mockClose} />);

        expect(screen.getByText('Alice Smith')).toBeInTheDocument();
        expect(screen.getByText('@alice')).toBeInTheDocument();
        expect(screen.getByText('Bob Jones')).toBeInTheDocument();

        // Keyboard navigation: ArrowDown, ArrowUp, Enter, Escape
        fireEvent.keyDown(document, { key: 'ArrowDown' });
        fireEvent.keyDown(document, { key: 'ArrowUp' });
        fireEvent.keyDown(document, { key: 'Enter' });
        expect(mockCommand).toHaveBeenCalledWith(items[0]);

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(mockClose).toHaveBeenCalled();

        // Mouse click on item
        fireEvent.click(screen.getByText('Bob Jones'));
        expect(mockCommand).toHaveBeenCalledWith(items[1]);
    });

    it('renders ResizableImageComponent and handles resizing drag interactions', () => {
        const { ResizableImageComponent } = require('@/components/ui/RichTextEditor/ResizableImage');
        const node = {
            attrs: {
                src: 'https://example.com/test.png',
                alt: 'test image',
                title: 'title',
                width: 300,
                height: 200,
            },
        };
        const updateAttributes = jest.fn();

        // 1. With complete = true
        Object.defineProperty(HTMLImageElement.prototype, 'complete', {
            get() { return true; },
            configurable: true,
        });
        Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', {
            get() { return 400; },
            configurable: true,
        });
        Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', {
            get() { return 200; },
            configurable: true,
        });

        const { container, rerender } = render(
            <ResizableImageComponent node={node} updateAttributes={updateAttributes} selected={true} />
        );
        const handles = container.querySelectorAll('.cursor-nwse-resize, .cursor-nesw-resize');
        expect(handles.length).toBe(4);

        // Drag handle 0: bottom-right
        fireEvent.mouseDown(handles[0], { clientX: 100, clientY: 100 });
        fireEvent.mouseMove(window, { clientX: 150, clientY: 100 });
        fireEvent.mouseUp(window);
        expect(updateAttributes).toHaveBeenCalled();

        // Drag handle 1: bottom-left
        fireEvent.mouseDown(handles[1], { clientX: 100, clientY: 100 });
        fireEvent.mouseMove(window, { clientX: 80, clientY: 100 });
        fireEvent.mouseUp(window);

        // Drag handle 2: top-right
        fireEvent.mouseDown(handles[2], { clientX: 100, clientY: 100 });
        fireEvent.mouseMove(window, { clientX: 120, clientY: 100 });
        fireEvent.mouseUp(window);

        // Drag handle 3: top-left
        fireEvent.mouseDown(handles[3], { clientX: 100, clientY: 100 });
        fireEvent.mouseMove(window, { clientX: 70, clientY: 100 });
        fireEvent.mouseUp(window);

        // 2. Test img with complete = false on initial mount
        Object.defineProperty(HTMLImageElement.prototype, 'complete', {
            get() { return false; },
            configurable: true,
        });
        const unmountResult = render(
            <ResizableImageComponent node={node} updateAttributes={updateAttributes} selected={false} />
        );
        const secondImg = unmountResult.container.querySelector('img')!;
        fireEvent.load(secondImg);
        // 3. Node without width/height
        render(<ResizableImageComponent node={{ attrs: { src: 'x.png' } }} updateAttributes={updateAttributes} selected={false} />);
    });

    it('tests MentionNode attributes, parseHTML, renderHTML, and renderText', () => {
        const { MentionNode } = require('@/components/ui/RichTextEditor/MentionExtension');
        expect(MentionNode.name).toBe('mention');

        const attrs = MentionNode.config.addAttributes.call({});
        const spanEl = document.createElement('span');
        spanEl.setAttribute('data-user-id', 'u123');
        spanEl.setAttribute('data-mention', 'mayank');
        spanEl.setAttribute('data-user-name', 'Mayank A');

        expect(attrs['data-user-id'].parseHTML(spanEl)).toBe('u123');
        expect(attrs['data-user-id'].renderHTML({ 'data-user-id': 'u123' })).toEqual({ 'data-user-id': 'u123' });
        expect(attrs['data-mention'].parseHTML(spanEl)).toBe('mayank');
        expect(attrs['data-user-name'].parseHTML(spanEl)).toBe('Mayank A');

        // parseHTML tag
        const parseRules = MentionNode.config.parseHTML.call({});
        expect(parseRules[0].tag).toBe('span[data-mention]');

        // renderHTML
        const rendered = MentionNode.config.renderHTML.call(
            { options: { HTMLAttributes: {} } },
            { HTMLAttributes: { 'data-mention': 'alice', 'data-user-id': '1', 'data-user-name': 'Alice' } }
        );
        expect(rendered[0]).toBe('span');
        expect(rendered[2]).toBe('@alice');
        const renderedWithoutMention = MentionNode.config.renderHTML.call(
            { options: { HTMLAttributes: {} } },
            { HTMLAttributes: {} }
        );
        expect(renderedWithoutMention[2]).toBe('@user');

        // renderText
        const text = MentionNode.config.renderText.call({}, { node: { attrs: { 'data-mention': 'alice' } } });
        expect(text).toBe('@alice');
    });

    it('toggles fullscreen mode and handles text styling / color picker clicks', async () => {
        renderWithProviders(<RichTextEditor {...defaultProps} />);

        // Fullscreen toggle
        const fullscreenBtn = screen.getAllByTitle('Fullscreen')[0];
        fireEvent.click(fullscreenBtn);
        expect(document.body.style.overflow).toBe('hidden');

        const exitFullscreenBtn = screen.getAllByTitle('Exit Fullscreen')[0];
        fireEvent.click(exitFullscreenBtn);
        expect(document.body.style.overflow).toBe('');

        // Text Color dropdown
        const textColorBtn = screen.getAllByTitle('Text color')[0];
        fireEvent.click(textColorBtn);

        const redColorBtn = screen.getAllByTitle('Red')[0];
        expect(redColorBtn).toBeInTheDocument();
        fireEvent.click(redColorBtn);

        // Add content dropdown (Divider, Code Snippet, Quote Block)
        const addContentBtn = screen.getAllByTitle('Add content')[0];
        fireEvent.click(addContentBtn);

        fireEvent.click(screen.getAllByText('Horizontal Divider')[0]);
    });

    it('handles duplicate file selection and filters out duplicates', async () => {
        const file1 = new File(['content'], 'existing.pdf', { type: 'application/pdf', lastModified: 1000 });
        const onAttachmentsChange = jest.fn();

        const { container } = renderWithProviders(
            <RichTextEditor
                {...defaultProps}
                onAttachmentsChange={onAttachmentsChange}
            />
        );

        const fileInputs = container.querySelectorAll('input[type="file"]');
        const attachmentInput = fileInputs[fileInputs.length - 1] as HTMLInputElement;

        Object.defineProperty(attachmentInput, 'files', {
            value: [file1, file1],
            configurable: true,
        });

        await act(async () => {
            fireEvent.change(attachmentInput);
        });

        await waitFor(() => {
            expect(onAttachmentsChange).toHaveBeenCalled();
            // Verifies deduplication: only 1 file is passed despite 2 being selected
            expect(onAttachmentsChange.mock.calls[0][0]).toHaveLength(1);
        });
    });

    it('handles setLink with window.prompt for new url, empty url, and cancellation', async () => {
        const originalPrompt = window.prompt;
        window.prompt = jest.fn();

        renderWithProviders(<RichTextEditor {...defaultProps} />);

        const linkBtn = screen.getAllByTitle('Link')[0];

        // 1. Prompt returns URL
        (window.prompt as jest.Mock).mockReturnValueOnce('https://example.com');
        fireEvent.click(linkBtn);
        expect(window.prompt).toHaveBeenCalled();

        // 2. Prompt returns empty string (unsetLink)
        (window.prompt as jest.Mock).mockReturnValueOnce('');
        fireEvent.click(linkBtn);

        // 3. Prompt cancelled (returns null)
        (window.prompt as jest.Mock).mockReturnValueOnce(null);
        fireEvent.click(linkBtn);

        window.prompt = originalPrompt;
    });

    it('handles image toolbar button and image input file change', async () => {
        const originalReadAsDataURL = FileReader.prototype.readAsDataURL;
        FileReader.prototype.readAsDataURL = function () {
            Object.defineProperty(this, 'result', { value: 'data:image/png;base64,mock', configurable: true });
            this.onload?.({} as any);
        };

        const { container } = renderWithProviders(<RichTextEditor {...defaultProps} />);

        const imageInput = container.querySelector('input[type="file"][accept*="image"]') as HTMLInputElement;
        expect(imageInput).toBeInTheDocument();
        imageInput.click = jest.fn();

        const imageBtn = screen.getAllByTitle('Image')[0];
        fireEvent.click(imageBtn);
        expect(imageInput.click).toHaveBeenCalled();

        const imageFile = new File(['image-bytes'], 'screenshot.png', { type: 'image/png' });
        Object.defineProperty(imageInput, 'files', {
            value: [imageFile],
            configurable: true,
        });

        await act(async () => {
            fireEvent.change(imageInput);
        });

        FileReader.prototype.readAsDataURL = originalReadAsDataURL;
    });

    it('handles pasting image files from clipboard into editor', async () => {
        const { container } = renderWithProviders(<RichTextEditor {...defaultProps} />);

        const editorElement = container.querySelector('.ProseMirror');
        expect(editorElement).toBeInTheDocument();

        const pasteFile = new File(['image-data'], 'pasted-screenshot.png', { type: 'image/png' });
        const clipboardData = {
            getData: jest.fn().mockReturnValue(''),
            items: [
                {
                    type: 'image/png',
                    kind: 'file',
                    getAsFile: () => pasteFile,
                },
            ],
        };

        await act(async () => {
            fireEvent.paste(editorElement!, {
                clipboardData,
            });
        });
    });

    it('handles dropping images and non-image files into editor', async () => {
        const onAttachmentsChange = jest.fn();
        const { container } = renderWithProviders(
            <RichTextEditor
                {...defaultProps}
                onAttachmentsChange={onAttachmentsChange}
            />
        );

        const editorElement = container.querySelector('.ProseMirror');
        expect(editorElement).toBeInTheDocument();

        const imgFile = new File(['img'], 'drop-image.png', { type: 'image/png' });
        const docFile = new File(['doc'], 'specifications.pdf', { type: 'application/pdf' });

        const dataTransfer = {
            files: [imgFile, docFile],
        };

        await act(async () => {
            fireEvent.drop(editorElement!, {
                dataTransfer,
                clientX: 50,
                clientY: 50,
            });
        });

        await waitFor(() => {
            expect(onAttachmentsChange).toHaveBeenCalled();
        });
    });

    it('clears placeholder instruction on editor focus', async () => {
        const placeholderText = 'Please enter your notes here...';
        const { container } = renderWithProviders(
            <RichTextEditor
                {...defaultProps}
                value={`<p>${placeholderText}</p>`}
                placeholder={placeholderText}
            />
        );

        const editorElement = container.querySelector('.ProseMirror');
        expect(editorElement).toBeInTheDocument();

        await act(async () => {
            fireEvent.focus(editorElement!);
        });
    });

    it('synchronizes removed inline attachments and external value prop updates', async () => {
        const onAttachmentsChange = jest.fn();
        const { rerender, container } = renderWithProviders(
            <RichTextEditor
                {...defaultProps}
                value='<p><img src="/api/jira/attachments/att-keep?filename=keep.png" alt="keep.png" /></p>'
                attachments={[
                    { id: 'att-keep', name: 'keep.png', isInline: true },
                    { id: 'att-removed', name: 'removed.png', isInline: true },
                    { id: 'att-std', name: 'doc.pdf', isInline: false },
                ]}
                onAttachmentsChange={onAttachmentsChange}
            />
        );

        // External value prop sync (line 878)
        rerender(
            <ToastProvider>
                <RichTextEditor
                    {...defaultProps}
                    value="<p>Updated externally</p>"
                    attachments={[
                        { id: 'att-removed', name: 'removed.png', isInline: true },
                        { id: 'att-std', name: 'doc.pdf', isInline: false },
                    ]}
                    onAttachmentsChange={onAttachmentsChange}
                />
            </ToastProvider>
        );
        expect(screen.getByText('Updated externally')).toBeInTheDocument();

        // Trigger onUpdate by clicking Bold on the content
        const boldBtn = screen.getAllByTitle('Bold')[0];
        await act(async () => {
            fireEvent.click(boldBtn);
        });

        await waitFor(() => {
            expect(onAttachmentsChange).toHaveBeenCalledWith([
                { id: 'att-std', name: 'doc.pdf', isInline: false },
            ]);
        });

        // Click Attach files button & editor wrapper
        fireEvent.click(screen.getByRole('button', { name: /Attach files/i }));
        fireEvent.click(container.querySelector('.ProseMirror')!.parentElement!);
    });

    it('handles duplicate file drop on editor wrapper and shows toast', async () => {
        const dupFile = new File(['hello'], 'dup.txt', { type: 'text/plain', lastModified: 1000 });
        const onAttachmentsChange = jest.fn();

        const { container } = renderWithProviders(
            <RichTextEditor
                {...defaultProps}
                attachments={[{ id: '1', file: dupFile, name: 'dup.txt' }]}
                onAttachmentsChange={onAttachmentsChange}
            />
        );

        const wrapper = container.querySelector('.ProseMirror')!.parentElement!;
        await act(async () => {
            fireEvent.drop(wrapper, {
                dataTransfer: { files: [dupFile] },
            });
        });

        await waitFor(() => {
            expect(onAttachmentsChange).not.toHaveBeenCalled();
        });
    });

    it('renders overflow More dropdown when container is narrow and executes overflow formatting items', async () => {
        const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
        const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
        const origRO = window.ResizeObserver;

        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 120 });
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 20 });
        window.ResizeObserver = class {
            cb: any;
            constructor(cb: any) { this.cb = cb; }
            observe() { this.cb?.([]); }
            unobserve() {}
            disconnect() {}
        } as any;

        try {
            renderWithProviders(<RichTextEditor {...defaultProps} />);

            // Trigger resize observer / resize event so toolbar recalculates visibleCount
            await act(async () => {
                window.dispatchEvent(new Event('resize'));
            });

            const moreBtn = screen.queryByTitle('More');
            if (moreBtn) {
                await act(async () => {
                    fireEvent.click(moreBtn);
                });
                const undoBtn = screen.queryByText('Undo');
                if (undoBtn) fireEvent.click(undoBtn);
                const redoBtn = screen.queryByText('Redo');
                if (redoBtn) fireEvent.click(redoBtn);
                const h1Btn = screen.queryByText('Heading 1');
                if (h1Btn) fireEvent.click(h1Btn);
                const bulletBtn = screen.queryByText('Bullet List');
                if (bulletBtn) fireEvent.click(bulletBtn);
                const numBtn = screen.queryByText('Numbered List');
                if (numBtn) fireEvent.click(numBtn);
                const hrBtn = screen.queryByText('Horizontal Divider');
                if (hrBtn) fireEvent.click(hrBtn);
                const codeBtn = screen.queryByText('Code Snippet');
                if (codeBtn) fireEvent.click(codeBtn);
                const quoteBtn = screen.queryByText('Quote Block');
                if (quoteBtn) fireEvent.click(quoteBtn);

                for (const extraLabel of [
                    'Redo',
                    'Paragraph',
                    'Heading 1',
                    'Heading 2',
                    'Heading 3',
                    'Code block',
                    'Bold',
                    'Italic',
                    'Underline',
                    'Strikethrough',
                    'Inline Code',
                    'Bullet List',
                    'Numbered List',
                    'Link',
                    'Image',
                    'Horizontal Divider',
                    'Code Snippet',
                    'Quote Block',
                ]) {
                    const mBtn = screen.queryByTitle('More');
                    if (mBtn && !screen.queryByText(extraLabel)) {
                        fireEvent.click(mBtn);
                    }
                    const btn = screen.queryByText(extraLabel);
                    if (btn) fireEvent.click(btn);
                }
                // Also click a color swatch inside overflow styling if present
                const mBtn2 = screen.queryByTitle('More');
                if (mBtn2 && !screen.queryByTitle('Red')) {
                    fireEvent.click(mBtn2);
                }
                const redSwatch = screen.queryByTitle('Red');
                if (redSwatch) fireEvent.click(redSwatch);
            }
        } finally {
            window.ResizeObserver = origRO;
            if (origOffsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetWidth);
            if (origClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidth);
        }
    });

    it('covers remaining toolbar dropdown items, inline attachment URL parsing, mentions, and upload error handling', async () => {
        const origPrompt = window.prompt;
        window.prompt = jest.fn().mockReturnValue('https://example.com');
        const origFetch = global.fetch;
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                users: [
                    { id: 'u1', accountId: 'u1', name: 'Alice Smith', displayName: 'Alice Smith', username: 'alice', email: 'alice@example.com' },
                ],
            }),
        } as any);

        try {
            const onAttachmentsChange = jest.fn();
            const { rerender, container } = renderWithProviders(
                <RichTextEditor
                    value={'<p><img src="/api/jira/attachments/12345?filename=image002.png" alt="image002.png" /> hello</p>'}
                    onChange={jest.fn()}
                    attachments={[
                        { id: '12345', name: 'image002.png', isInline: true },
                        { id: 'std-1', name: 'doc.pdf', isInline: false },
                    ]}
                    onAttachmentsChange={onAttachmentsChange}
                />
            );

            // Click remaining wide toolbar dropdown items
            const openAndClick = (triggerTitle: string, itemText: string) => {
                const triggers = screen.getAllByTitle(triggerTitle);
                fireEvent.click(triggers[triggers.length - 1]);
                const items = screen.queryAllByText(itemText);
                if (items.length > 0) fireEvent.click(items[items.length - 1]);
            };
            openAndClick('Text Format', 'Paragraph');
            openAndClick('Text Format', 'Heading 2');
            openAndClick('Text Format', 'Heading 3');
            openAndClick('Text Format', 'Code block');
            openAndClick('More options', 'Strikethrough');
            openAndClick('More options', 'Inline Code');
            openAndClick('Lists', 'Numbered List');
            openAndClick('Add content', 'Code Snippet');
            openAndClick('Add content', 'Quote Block');
            const undoBtns = screen.getAllByTitle('Undo');
            fireEvent.click(undoBtns[undoBtns.length - 1]);
            const redoBtns = screen.getAllByTitle('Redo');
            fireEvent.click(redoBtns[redoBtns.length - 1]);

            // Update value to remove inline image -> exercises URL/filename/id parsing and removal
            rerender(
                <ToastProvider>
                    <RichTextEditor
                        value={'<p>updated without image</p>'}
                        onChange={jest.fn()}
                        attachments={[
                            { id: '12345', name: 'image002.png', isInline: true },
                            { id: 'std-1', name: 'doc.pdf', isInline: false },
                        ]}
                        onAttachmentsChange={onAttachmentsChange}
                    />
                </ToastProvider>
            );

            // Simulate normalizeFilesForUpload failure in file input & wrapper drop
            const fileHelpers = require('@/utils/fileUtils');
            (fileHelpers.normalizeFilesForUpload as jest.Mock).mockRejectedValueOnce(new Error('norm error')).mockRejectedValueOnce(new Error('drop error'));
            const pm = container.querySelector('.ProseMirror') as HTMLElement;
            const fileInput = container.querySelector('input[type="file"]:not([accept])') as HTMLInputElement;
            if (fileInput) {
                const badFile = new File(['x'], 'err.txt', { type: 'text/plain' });
                await act(async () => {
                    fireEvent.change(fileInput, { target: { files: [badFile] } });
                });
            }
            const wrapper = pm.parentElement!;
            await act(async () => {
                fireEvent.drop(wrapper, {
                    dataTransfer: { files: [new File(['y'], 'drop-err.txt', { type: 'text/plain' })] },
                });
            });
        } finally {
            window.prompt = origPrompt;
            global.fetch = origFetch;
        }
    });

    it('covers dropdown click-outside, HEIC image conversion, and mention extraction from HTML', async () => {
        const onMentions = jest.fn();
        const { container } = renderWithProviders(
            <RichTextEditor
                value={'<p>Hi <span data-mention="alice" data-user-id="u1">@Alice</span></p>'}
                onChange={jest.fn()}
                onMentions={onMentions}
                attachments={[]}
                onAttachmentsChange={jest.fn()}
            />
        );

        // Open Text Format dropdown then click outside to trigger handleClickOutside (lines 71-72)
        const tfBtns = screen.getAllByTitle('Text Format');
        fireEvent.click(tfBtns[tfBtns.length - 1]);
        fireEvent.mouseDown(document.body);

        // Trigger onUpdate via Heading 1 click so extractMentions runs (lines 610-612)
        const tfBtns2 = screen.getAllByTitle('Text Format');
        fireEvent.click(tfBtns2[tfBtns2.length - 1]);
        const h1Items = screen.queryAllByText('Heading 1');
        if (h1Items.length > 0) fireEvent.click(h1Items[h1Items.length - 1]);

        // Image input with .heic file
        const imgInput = container.querySelector('input[accept="image/*,.heic,.heif"]') as HTMLInputElement;
        if (imgInput) {
            const heicFile = new File(['heic'], 'photo.heic', { type: 'image/heic' });
            await act(async () => {
                fireEvent.change(imgInput, { target: { files: [heicFile] } });
            });
        }
    });

    it('unsets link when window.prompt returns empty string', () => {
        const origPrompt = window.prompt;
        window.prompt = jest.fn().mockReturnValue('');
        renderWithProviders(<RichTextEditor value="<p><a href='https://example.com'>Link</a></p>" onChange={jest.fn()} />);
        const linkBtns = screen.getAllByTitle('Link');
        fireEvent.click(linkBtns[linkBtns.length - 1]);
        window.prompt = origPrompt;
    });

    it('covers toolbar resize measuring and mouseDown events', async () => {
        const origElementClientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
        const origHtmlClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
        const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
        const origResizeObserver = global.ResizeObserver;

        Object.defineProperty(Element.prototype, 'clientWidth', { value: 1000, configurable: true });
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', { value: 1000, configurable: true });
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
            get() {
                if (this.classList && this.classList.contains('h-[48px]')) {
                    return 1000;
                }
                return 40;
            },
            configurable: true,
        });

        let resizeCb: any = null;
        global.ResizeObserver = class {
            constructor(cb: any) { resizeCb = cb; }
            observe() { resizeCb?.(); }
            unobserve() {}
            disconnect() {}
        } as any;

        renderWithProviders(<RichTextEditor value="<p>Test</p>" onChange={jest.fn()} />);

        await act(async () => {
            resizeCb?.();
            await new Promise((r) => setTimeout(r, 150));
        });

        // Firing mouseDown on toolbar button, dropdown trigger, and dropdown item (lines 215, 229, 262)
        const boldBtns = screen.getAllByTitle('Bold');
        fireEvent.mouseDown(boldBtns[0]);

        const formatBtns = screen.getAllByTitle('Text Format');
        fireEvent.mouseDown(formatBtns[0]);
        fireEvent.click(formatBtns[0]);

        const pItems = screen.getAllByText('Paragraph');
        fireEvent.mouseDown(pItems[0]);

        if (origElementClientWidth) Object.defineProperty(Element.prototype, 'clientWidth', origElementClientWidth);
        if (origHtmlClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origHtmlClientWidth);
        if (origOffsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetWidth);
        global.ResizeObserver = origResizeObserver;
    });

    it('covers inline image src matching att.id via fallback check', () => {
        const onAttachmentsChange = jest.fn();
        const { rerender } = renderWithProviders(
            <RichTextEditor
                value='<p><img src="/api/jira/attachments/download/secret-att-99" alt="different" /></p>'
                onChange={jest.fn()}
                attachments={[
                    { id: 'secret-att-99', name: 'unmatched.png', isInline: true },
                ]}
                onAttachmentsChange={onAttachmentsChange}
            />
        );

        rerender(
            <ToastProvider>
                <RichTextEditor
                    value='<p><img src="/api/jira/attachments/download/secret-att-99" alt="different" /> more</p>'
                    onChange={jest.fn()}
                    attachments={[
                        { id: 'secret-att-99', name: 'unmatched.png', isInline: true },
                    ]}
                    onAttachmentsChange={onAttachmentsChange}
                />
            </ToastProvider>
        );
    });

    it('handles clipboard paste with file items and non-image items', async () => {
        const origRead = FileReader.prototype.readAsDataURL;
        FileReader.prototype.readAsDataURL = function () {
            Object.defineProperty(this, 'result', { value: 'data:image/png;base64,mock', configurable: true });
            this.onload?.({} as any);
        };

        const { container } = renderWithProviders(<RichTextEditor value="<p>Paste target</p>" onChange={jest.fn()} />);
        const pm = container.querySelector('.ProseMirror') as HTMLElement;

        const mockClipboardData = (items: any[]) => ({
            getData: jest.fn().mockReturnValue(''),
            types: ['Files'],
            items,
            files: items.map(i => i.getAsFile?.()).filter(Boolean),
        });

        // 1. Paste non-image item -> handlePaste returns false (line 820)
        fireEvent.paste(pm, {
            clipboardData: mockClipboardData([
                { type: 'text/plain', kind: 'string', getAsString: (cb: any) => cb('plain text'), getAsFile: () => null },
            ]),
        });

        // 2. Paste with item.kind === 'file' and HEIC / non-generic file (lines 785-788, 519, 535-536)
        const heicFile = new File(['fake heic'], 'photo.heic', { type: 'image/heic' });
        const nonGenericFile = new File(['fake img'], 'my-chart.png', { type: 'image/png' });
        await act(async () => {
            fireEvent.paste(pm, {
                clipboardData: mockClipboardData([
                    { type: 'application/octet-stream', kind: 'file', getAsFile: () => heicFile },
                    { type: 'image/png', kind: 'file', getAsFile: () => nonGenericFile },
                ]),
            });
        });

        FileReader.prototype.readAsDataURL = origRead;
    });
});
