"use client";
import React, { useRef, ChangeEvent, useCallback, useState, useEffect } from 'react';
import {
    Undo, Redo, Bold, Italic, MoreHorizontal,
    AlignLeft, AlignCenter, AlignRight, Baseline, Highlighter, Strikethrough,
    List as ListIcon, ListOrdered, CheckSquare, Link as LinkIcon, Image as ImageIcon, Plus, Maximize2, Minimize2,
    Paperclip, Trash2, ChevronDown, UnderlineIcon,
    Code, Subscript as SubscriptIcon, Superscript as SuperscriptIcon,
    Heading1, Heading2, Heading3, TextQuote, Minus, FileCode2,
    Type
} from 'lucide-react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Underline } from '@tiptap/extension-underline';
import { Link } from '@tiptap/extension-link';
import { TextAlign } from '@tiptap/extension-text-align';
import { Color } from '@tiptap/extension-color';
import { TextStyle } from '@tiptap/extension-text-style';
import { Highlight } from '@tiptap/extension-highlight';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { ResizableImage } from './ResizableImage';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { MentionNode } from './MentionExtension';
import { useToast } from '../Toast/Toast';
import { MentionList, MentionOption } from './MentionList';
import { useMentionSuggestions } from '@/hooks/useMentionSuggestions';
import { BLOCKED_EXTENSIONS } from '@/config/constants';
import { isHeicFile, convertHeicToJpeg, normalizeFilesForUpload } from '@/utils/fileUtils';

export interface Attachment {
    file?: File;        // undefined for JIRA-sourced attachments that have no local File object
    name?: string;      // fallback display name when file is absent
    id: string;
    isInline?: boolean;
}

interface RichTextEditorProps {
    value: string;
    onChange: (val: string) => void;
    attachments?: Attachment[];
    onAttachmentsChange?: (attachments: Attachment[]) => void;
    placeholder?: string;
    hideAttachments?: boolean;
    onMentions?: (mentionedUserIds: string[]) => void;
    disableMentions?: boolean;
}



const Divider = () => <div className="w-px h-6 bg-border mx-1 shrink-0" />;

// ---- Dropdown Component ----
const ToolbarDropdown = ({
    trigger,
    children,
    isOpen,
    onToggle
}: {
    trigger: (toggle: () => void) => React.ReactNode,
    children: React.ReactNode,
    isOpen: boolean,
    onToggle: () => void
}) => {
    const dropdownRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                onToggle();
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen, onToggle]);

    return (
        <div className="relative shrink-0" ref={dropdownRef}>
            {trigger(onToggle)}
            {isOpen && (
                <div className="absolute top-full left-0 mt-1 z-50 bg-card border border-border rounded-md shadow-lg py-1 min-w-[160px]">
                    {children}
                </div>
            )}
        </div>
    );
};

// ---- Editor Toolbar ----
const EditorToolbar = ({
    editor,
    isFullscreen,
    onToggleFullscreen,
    attachments,
    onAttachmentsChange
}: {
    editor: any,
    isFullscreen: boolean,
    onToggleFullscreen: () => void,
    attachments: Attachment[],
    onAttachmentsChange: (attachments: Attachment[]) => void
}) => {
    const [openDropdown, setOpenDropdown] = useState<string | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const groupsRef = useRef<(HTMLDivElement | null)[]>([]);
    const [visibleCount, setVisibleCount] = useState(10);
    const [isMeasuring, setIsMeasuring] = useState(true);
    const imageInputRef = useRef<HTMLInputElement>(null);

    const toggleDropdown = (name: string) => {
        setOpenDropdown(prev => prev === name ? null : name);
    };

    const setLink = useCallback(() => {
        if (!editor) return;
        const previousUrl = editor.getAttributes('link').href;
        const url = window.prompt('URL', previousUrl);
        if (url === null) return;
        if (url === '') {
            editor.chain().focus().extendMarkRange('link').unsetLink().run();
            return;
        }
        editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    }, [editor]);

    const setImage = useCallback(() => {
        if (!editor) return;
        imageInputRef.current?.click();
        setOpenDropdown(null);
    }, [editor]);

    const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
        let file = e.target.files?.[0];
        if (file && editor) {
            if (isHeicFile(file)) {
                file = await convertHeicToJpeg(file);
            }
            const finalFile = file;

            // Insert into editor with metadata
            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result === 'string') {
                    editor.chain().focus().setImage({
                        src: reader.result,
                        alt: finalFile.name // Critical for backend matching
                    }).run();
                }
            };
            reader.readAsDataURL(finalFile);
        }
        if (imageInputRef.current) {
            imageInputRef.current.value = "";
        }
    };

    useEffect(() => {
        const handleResize = () => {
            if (!containerRef.current) return;
            const containerWidth = containerRef.current.offsetWidth;
            const actionButtonsWidth = 80; // Fullscreen + more button
            const availableWidth = containerWidth - actionButtonsWidth - 40; // Safety margin

            let currentWidth = 0;
            let count = 0;

            if (editor) {
                // Ensure we have rendered groups before measuring
                const currentGroups = groupsRef.current.filter(Boolean);
                if (currentGroups.length > 0) {
                    for (let i = 0; i < currentGroups.length; i++) {
                        const group = currentGroups[i];
                        if (group) {
                            currentWidth += group.offsetWidth + 8;
                            if (currentWidth <= availableWidth) {
                                count++;
                            } else {
                                break;
                            }
                        }
                    }
                    setVisibleCount(count);
                    setIsMeasuring(false);
                }
            }
        };

        const observer = new ResizeObserver(handleResize);
        if (containerRef.current) observer.observe(containerRef.current);
        const timer = setTimeout(handleResize, 100);
        return () => {
            observer.disconnect();
            clearTimeout(timer);
        };
    }, [editor, isMeasuring]);

    if (!editor) {
        return null;
    }

    const ToolbarGroup = ({ children, index }: { children: React.ReactNode, index?: number }) => (
        <div
            ref={el => { if (index !== undefined) groupsRef.current[index] = el; }}
            className="flex items-center gap-1 shrink-0"
        >
            {children}
        </div>
    );

    const ToolbarButton = ({ icon: Icon, onClick, isActive = false, title, children, className = "" }: { icon?: any, onClick: () => void, isActive?: boolean, title: string, children?: React.ReactNode, className?: string }) => (
        <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick(); }}
            title={title}
            className={`h-8 w-8 flex items-center justify-center rounded-md transition-colors shrink-0 ${isActive
                ? 'bg-neutral-100 text-foreground'
                : 'text-muted-foreground hover:bg-neutral-20'
                } ${className}`}
        >
            {Icon ? <Icon className="w-4 h-4" /> : children}
        </button>
    );

    const DropdownItem = ({ onClick, children, icon: Icon, isActive = false, closeOnClick = true }: { onClick: () => void, children: React.ReactNode, icon?: any, isActive?: boolean, closeOnClick?: boolean }) => (
        <div
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClick();
                if (closeOnClick) setOpenDropdown(null);
            }}
            className={`flex items-center gap-2 px-3 py-2 cursor-pointer text-sm transition-colors whitespace-nowrap ${isActive ? 'bg-neutral-100 font-medium' : 'text-foreground hover:bg-neutral-20'}`}
        >
            {Icon && <Icon className="w-4 h-4" />}
            {children}
        </div>
    );

    const groups = [
        {
            id: 'history', title: 'History', render: (
                <ToolbarGroup key="history" index={0}>
                    <ToolbarButton title="Undo" icon={Undo} onClick={() => editor.chain().focus().undo().run()} />
                    <ToolbarButton title="Redo" icon={Redo} onClick={() => editor.chain().focus().redo().run()} />
                    <Divider />
                </ToolbarGroup>
            )
        },
        {
            id: 'format', title: 'Text Style', render: (
                <ToolbarGroup key="format" index={1}>
                    <ToolbarDropdown
                        isOpen={openDropdown === 'format'}
                        onToggle={() => toggleDropdown('format')}
                        trigger={(toggle) => (
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(); }}
                                title="Text Format"
                                className="flex items-center gap-1 h-8 px-2 rounded-md text-muted-foreground hover:bg-neutral-20 transition-colors text-sm font-medium whitespace-nowrap"
                            >
                                Tt <ChevronDown className="w-4 h-4 text-neutral-400" />
                            </button>
                        )}
                    >
                        <DropdownItem onClick={() => editor.chain().focus().setParagraph().run()} isActive={editor.isActive('paragraph')}>Paragraph</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} isActive={editor.isActive('heading', { level: 1 })}>Heading 1</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} isActive={editor.isActive('heading', { level: 2 })}>Heading 2</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} isActive={editor.isActive('heading', { level: 3 })}>Heading 3</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleCodeBlock().run()} isActive={editor.isActive('codeBlock')}>Code block</DropdownItem>
                    </ToolbarDropdown>
                    <Divider />
                </ToolbarGroup>
            )
        },
        {
            id: 'basic', title: 'Basic Formatting', render: (
                <ToolbarGroup key="basic" index={2}>
                    <ToolbarButton title="Bold" icon={Bold} onClick={() => editor.chain().focus().toggleBold().run()} isActive={editor.isActive('bold')} />
                    <ToolbarButton title="Italic" icon={Italic} onClick={() => editor.chain().focus().toggleItalic().run()} isActive={editor.isActive('italic')} />
                    <ToolbarDropdown
                        isOpen={openDropdown === 'more'}
                        onToggle={() => toggleDropdown('more')}
                        trigger={(toggle) => <ToolbarButton title="More options" icon={MoreHorizontal} onClick={toggle} />}
                    >
                        <DropdownItem onClick={() => editor.chain().focus().toggleUnderline().run()} isActive={editor.isActive('underline')} icon={UnderlineIcon}>Underline</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleStrike().run()} isActive={editor.isActive('strike')} icon={Strikethrough}>Strikethrough</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleCode().run()} isActive={editor.isActive('code')} icon={Code}>Inline Code</DropdownItem>
                        {/* <DropdownItem onClick={() => editor.chain().focus().toggleSubscript().run()} isActive={editor.isActive('subscript')} icon={SubscriptIcon}>Subscript</DropdownItem> */}
                        {/* <DropdownItem onClick={() => editor.chain().focus().toggleSuperscript().run()} isActive={editor.isActive('superscript')} icon={SuperscriptIcon}>Superscript</DropdownItem> */}
                    </ToolbarDropdown>
                    <Divider />
                </ToolbarGroup>
            )
        },
        // {
        //     id: 'align', title: 'Alignment', render: (
        //         <ToolbarGroup key="align" index={3}>
        //             <ToolbarDropdown
        //                 isOpen={openDropdown === 'align'}
        //                 onToggle={() => toggleDropdown('align')}
        //                 trigger={(toggle) => (
        //                     <ToolbarButton
        //                         title="Alignment"
        //                         icon={editor.isActive({ textAlign: 'center' }) ? AlignCenter : editor.isActive({ textAlign: 'right' }) ? AlignRight : AlignLeft}
        //                         onClick={toggle}
        //                     />
        //                 )}
        //             >
        //                 <DropdownItem onClick={() => editor.chain().focus().setTextAlign('left').run()} isActive={editor.isActive({ textAlign: 'left' })} icon={AlignLeft}>Align Left</DropdownItem>
        //                 <DropdownItem onClick={() => editor.chain().focus().setTextAlign('center').run()} isActive={editor.isActive({ textAlign: 'center' })} icon={AlignCenter}>Align Center</DropdownItem>
        //                 <DropdownItem onClick={() => editor.chain().focus().setTextAlign('right').run()} isActive={editor.isActive({ textAlign: 'right' })} icon={AlignRight}>Align Right</DropdownItem>
        //             </ToolbarDropdown>
        //             <Divider />
        //         </ToolbarGroup>
        //     )
        // },
        {
            id: 'styling', title: 'Text Styling', render: (
                <ToolbarGroup key="styling" index={4}>
                    <ToolbarDropdown
                        isOpen={openDropdown === 'textColor'}
                        onToggle={() => toggleDropdown('textColor')}
                        trigger={(toggle) => <ToolbarButton title="Text color" icon={Baseline} onClick={toggle} isActive={editor.isActive('textStyle', { color: true })} />}
                    >
                        <div className="p-2 grid grid-cols-5 gap-1 min-w-[150px]">
                            {[
                                { color: '#000000', name: 'Black' },
                                { color: '#EF4444', name: 'Red' },
                                { color: '#F97316', name: 'Orange' },
                                { color: '#F59E0B', name: 'Yellow' },
                                { color: '#10B981', name: 'Green' },
                                { color: '#3B82F6', name: 'Blue' },
                                { color: '#6366F1', name: 'Indigo' },
                                { color: '#8B5CF6', name: 'Purple' },
                                { color: '#EC4899', name: 'Pink' },
                                { color: '#6B7280', name: 'Gray' }
                            ].map(({ color, name }) => (
                                <button key={color} onMouseDown={(e) => e.preventDefault()} className="w-6 h-6 rounded-full border border-border hover:scale-110 transition-transform" style={{ backgroundColor: color }} onClick={() => { editor.chain().focus().setColor(color).run(); setOpenDropdown(null); }} title={name} />
                            ))}
                        </div>
                    </ToolbarDropdown>
                    {/* <ToolbarDropdown
                        isOpen={openDropdown === 'highlight'}
                        onToggle={() => toggleDropdown('highlight')}
                        trigger={(toggle) => <ToolbarButton title="Highlight" icon={Highlighter} onClick={toggle} isActive={editor.isActive('highlight')} />}
                    >
                        <div className="p-2 grid grid-cols-5 gap-1 min-w-[150px]">
                            {['#FEF08A', '#BBF7D0', '#BFDBFE', '#DDD6FE', '#FBCFE8', '#FECACA', '#FED7AA', '#E5E7EB'].map(color => (
                                <button key={color} className="w-6 h-6 rounded-md border border-border hover:scale-110 transition-transform" style={{ backgroundColor: color }} onClick={() => { editor.chain().focus().setHighlight({ color }).run(); setOpenDropdown(null); }} title={color} />
                            ))}
                        </div>
                    </ToolbarDropdown> */}
                    <Divider />
                </ToolbarGroup>
            )
        },
        {
            id: 'lists', title: 'Lists & Tasks', render: (
                <ToolbarGroup key="lists" index={5}>
                    <ToolbarDropdown
                        isOpen={openDropdown === 'lists'}
                        onToggle={() => toggleDropdown('lists')}
                        trigger={(toggle) => <ToolbarButton title="Lists" icon={editor.isActive('orderedList') ? ListOrdered : ListIcon} onClick={toggle} />}
                    >
                        <DropdownItem onClick={() => editor.chain().focus().toggleBulletList().run()} isActive={editor.isActive('bulletList')} icon={ListIcon}>Bullet List</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleOrderedList().run()} isActive={editor.isActive('orderedList')} icon={ListOrdered}>Numbered List</DropdownItem>
                    </ToolbarDropdown>
                    {/* <ToolbarButton title="Checklist" icon={CheckSquare} onClick={() => editor.chain().focus().toggleTaskList().run()} isActive={editor.isActive('taskList')} /> */}
                    <Divider />
                </ToolbarGroup>
            )
        },
        {
            id: 'insert', title: 'Insert Tools', render: (
                <ToolbarGroup key="insert" index={6}>
                    <ToolbarButton title="Link" icon={LinkIcon} onClick={setLink} isActive={editor.isActive('link')} />
                    <ToolbarButton title="Image" icon={ImageIcon} onClick={setImage} />
                    <ToolbarDropdown
                        isOpen={openDropdown === 'insert'}
                        onToggle={() => toggleDropdown('insert')}
                        trigger={(toggle) => <ToolbarButton title="Add content" icon={Plus} onClick={toggle} />}
                    >
                        <DropdownItem onClick={() => editor.chain().focus().setHorizontalRule().run()} icon={Minus}>Horizontal Divider</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleCodeBlock().run()} isActive={editor.isActive('codeBlock')} icon={FileCode2}>Code Snippet</DropdownItem>
                        <DropdownItem onClick={() => editor.chain().focus().toggleBlockquote().run()} isActive={editor.isActive('blockquote')} icon={TextQuote}>Quote Block</DropdownItem>
                    </ToolbarDropdown>
                </ToolbarGroup>
            )
        }
    ];

    return (
        <div ref={containerRef} className="flex items-center gap-2 border-b border-border bg-neutral-10 px-4 py-2 relative h-[48px] z-10 rounded-t-lg">
            <input
                type="file"
                ref={imageInputRef}
                onChange={handleImageFileChange}
                accept="image/*,.heic,.heif"
                className="hidden"
            />
            {isMeasuring && (
                <div className="absolute opacity-0 pointer-events-none flex whitespace-nowrap">
                    {groups.map((g, i) => (
                        <div key={g.id} ref={el => { groupsRef.current[i] = el; }} className="flex shrink-0">
                            {g.render}
                        </div>
                    ))}
                </div>
            )}
            <div className="flex items-center gap-2 shrink-0">
                {groups.slice(0, visibleCount).map(g => g.render)}
            </div>
            {visibleCount < groups.length && (
                <ToolbarGroup index={100}>
                    <ToolbarDropdown
                        isOpen={openDropdown === 'overflow'}
                        onToggle={() => toggleDropdown('overflow')}
                        trigger={(toggle) => (
                            <ToolbarButton
                                title="More"
                                icon={ChevronDown}
                                onClick={toggle}
                                className={openDropdown === 'overflow' ? 'bg-muted' : ''}
                            />
                        )}
                    >
                        <div className="flex flex-col py-1 max-h-[70vh] overflow-y-auto">
                            {groups.slice(visibleCount).map(g => (
                                <div key={g.id} className="px-1 border-b border-border last:border-0">
                                    <div className="px-3 py-1.5 text-[10px] font-bold text-neutral-400 uppercase tracking-tight">{g.title}</div>
                                    <div className="flex flex-col">
                                        {g.id === 'history' && (
                                            <div className="flex">
                                                <DropdownItem onClick={() => editor.chain().focus().undo().run()} icon={Undo}>Undo</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().redo().run()} icon={Redo}>Redo</DropdownItem>
                                            </div>
                                        )}
                                        {g.id === 'format' && (
                                            <div className="flex flex-col">
                                                <DropdownItem onClick={() => editor.chain().focus().setParagraph().run()} isActive={editor.isActive('paragraph')}>Paragraph</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} isActive={editor.isActive('heading', { level: 1 })}>Heading 1</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} isActive={editor.isActive('heading', { level: 2 })}>Heading 2</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} isActive={editor.isActive('heading', { level: 3 })}>Heading 3</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleCodeBlock().run()} isActive={editor.isActive('codeBlock')}>Code block</DropdownItem>
                                            </div>
                                        )}
                                        {g.id === 'basic' && (
                                            <div className="flex flex-col">
                                                <DropdownItem onClick={() => editor.chain().focus().toggleBold().run()} isActive={editor.isActive('bold')} icon={Bold}>Bold</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleItalic().run()} isActive={editor.isActive('italic')} icon={Italic}>Italic</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleUnderline().run()} isActive={editor.isActive('underline')} icon={UnderlineIcon}>Underline</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleStrike().run()} isActive={editor.isActive('strike')} icon={Strikethrough}>Strikethrough</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleCode().run()} isActive={editor.isActive('code')} icon={Code}>Inline Code</DropdownItem>
                                            </div>
                                        )}
                                        {g.id === 'styling' && (
                                            <div className="p-2 grid grid-cols-5 gap-1 min-w-[150px]">
                                                {[
                                                    { color: '#000000', name: 'Black' },
                                                    { color: '#EF4444', name: 'Red' },
                                                    { color: '#F97316', name: 'Orange' },
                                                    { color: '#F59E0B', name: 'Yellow' },
                                                    { color: '#10B981', name: 'Green' },
                                                    { color: '#3B82F6', name: 'Blue' },
                                                    { color: '#6366F1', name: 'Indigo' },
                                                    { color: '#8B5CF6', name: 'Purple' },
                                                    { color: '#EC4899', name: 'Pink' },
                                                    { color: '#6B7280', name: 'Gray' }
                                                ].map(({ color, name }) => (
                                                    <button key={color} onMouseDown={(e) => e.preventDefault()} className="w-6 h-6 rounded-full border border-border hover:scale-110 transition-transform" style={{ backgroundColor: color }} onClick={() => { editor.chain().focus().setColor(color).run(); setOpenDropdown(null); }} title={name} />
                                                ))}
                                            </div>
                                        )}
                                        {g.id === 'lists' && (
                                            <div className="flex flex-col">
                                                <DropdownItem onClick={() => editor.chain().focus().toggleBulletList().run()} isActive={editor.isActive('bulletList')} icon={ListIcon}>Bullet List</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleOrderedList().run()} isActive={editor.isActive('orderedList')} icon={ListOrdered}>Numbered List</DropdownItem>
                                            </div>
                                        )}
                                        {g.id === 'insert' && (
                                            <div className="flex flex-col">
                                                <DropdownItem onClick={setLink} isActive={editor.isActive('link')} icon={LinkIcon}>Link</DropdownItem>
                                                <DropdownItem onClick={setImage} icon={ImageIcon}>Image</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().setHorizontalRule().run()} icon={Minus}>Horizontal Divider</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleCodeBlock().run()} isActive={editor.isActive('codeBlock')} icon={FileCode2}>Code Snippet</DropdownItem>
                                                <DropdownItem onClick={() => editor.chain().focus().toggleBlockquote().run()} isActive={editor.isActive('blockquote')} icon={TextQuote}>Quote Block</DropdownItem>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </ToolbarDropdown>
                </ToolbarGroup>
            )}
            <div className="flex-grow min-w-4" />
            <ToolbarGroup>
                <ToolbarButton title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"} icon={isFullscreen ? Minimize2 : Maximize2} onClick={onToggleFullscreen} />
            </ToolbarGroup>
        </div>
    );
};

interface ProcessedInlineImage {
    file: File;
    src: string;
}

async function processInlineImages(files: File[]): Promise<ProcessedInlineImage[]> {
    const promises = files.map(async (file, index) => {
        let processedFile = file;
        if (isHeicFile(file)) {
            processedFile = await convertHeicToJpeg(file);
        }

        let fileName = processedFile.name;
        const lowerName = fileName?.toLowerCase() || '';
        const isGeneric = !fileName ||
            lowerName === "blob" ||
            lowerName.includes("untitled") ||
            lowerName.includes("pasted") ||
            lowerName.includes("clipboard") ||
            /^image\.(png|jpe?g|gif|webp|svg)$/i.test(lowerName);

        if (isGeneric) {
            let ext = processedFile.type.split('/')[1] || 'png';
            if (ext === 'jpeg') ext = 'jpg';
            fileName = `inline-${Date.now()}-${index}.${ext}`;
        } else if (!fileName.startsWith('inline-')) {
            fileName = `inline-${fileName}`;
        }

        const renamedFile = new File([processedFile], fileName, { type: processedFile.type });
        
        // Read file contents to base64
        const src = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
                resolve(typeof reader.result === 'string' ? reader.result : '');
            };
            reader.readAsDataURL(renamedFile);
        });

        if (src) {
            return { file: renamedFile, src };
        }
        /* istanbul ignore next -- fallback if FileReader fails */
        return null;
    });

    const results = await Promise.all(promises);
    return results.filter((r): r is ProcessedInlineImage => r !== null);
}

export function RichTextEditor({
    value,
    onChange,
    attachments = [],
    onAttachmentsChange = () => { },
    placeholder = "Write a description...",
    hideAttachments = false,
    onMentions = () => { },
    disableMentions = false
}: RichTextEditorProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);

    useEffect(() => {
        if (isFullscreen) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [isFullscreen]);

    const { users, loading: suggestionsLoading, fetchUsers } = useMentionSuggestions();
    const mentionListRef = useRef<HTMLDivElement>(null);
    const editorWrapperRef = useRef<HTMLDivElement>(null);
    const [isDragOver, setIsDragOver] = useState(false);

    // Mention state machine
    const [mentionActive, setMentionActive] = useState(false);
    const [mentionQuery, setMentionQuery] = useState('');
    const [mentionPos, setMentionPos] = useState<{ top: number; left: number } | null>(null);

    /* istanbul ignore next -- Mention popover only opens with ProseMirror caret geometry */
    const closeMention = useCallback(() => {
        setMentionActive(false);
        setMentionQuery('');
        setMentionPos(null);
    }, []);

    // Extract mentions from HTML content
    const extractMentions = useCallback((html: string): string[] => {
        const parser = new DOMParser();
        try {
            const doc = parser.parseFromString(html, 'text/html');
            const mentionElements = doc.querySelectorAll('[data-mention]');
            const userIds: string[] = [];

            mentionElements.forEach((el) => {
                const userId = el.getAttribute('data-user-id');
                if (userId && !userIds.includes(userId)) {
                    userIds.push(userId);
                }
            });

            return userIds;
        } catch {
            /* istanbul ignore next -- DOMParser exception fallback */
            return [];
        }
    }, []);

    const attachmentsRef = useRef(attachments);
    attachmentsRef.current = attachments;
    const onAttachmentsChangeRef = useRef(onAttachmentsChange);
    onAttachmentsChangeRef.current = onAttachmentsChange;

    const [, setTick] = useState(0);

    const editor = useEditor({
        extensions: [
            StarterKit,
            Underline,
            Link.configure({
                openOnClick: false,
            }),
            // TextAlign.configure({
            //     types: ['heading', 'paragraph'],
            // }),
            Color,
            TextStyle,
            // Highlight.configure({ multicolor: true }),
            TaskList,
            TaskItem.configure({
                nested: true,
            }),
            ResizableImage.configure({
                inline: true,
                allowBase64: true,
            }),
            // Subscript,
            // Superscript,
            MentionNode,
        ],
        content: value,
        immediatelyRender: false,
        onSelectionUpdate: () => {
            setTick(t => t + 1);
        },
        onTransaction: () => {
            setTick(t => t + 1);
        },
        onUpdate: ({ editor }) => {
            const html = editor.getHTML();
            onChange(html);
            const mentionedIds = extractMentions(html);
            onMentions(mentionedIds);

            // Synchronize inline attachments: if an inline attachment is no longer in the HTML, remove it!
            const currentAttachments = attachmentsRef.current;
            if (currentAttachments && currentAttachments.length > 0) {
                const doc = new DOMParser().parseFromString(html, 'text/html');
                const inlineImgs = Array.from(doc.querySelectorAll('img'));

                // Build a rich set of identifiers present in the current editor HTML
                const inlineIdentifiers = new Set<string>();
                inlineImgs.forEach(img => {
                    const src = img.getAttribute('src') || '';
                    const alt = img.getAttribute('alt') || '';
                    if (src) inlineIdentifiers.add(src);
                    if (alt) inlineIdentifiers.add(alt);
                    // Also extract the filename from proxy URL query params
                    // e.g. /api/jira/attachments/12345?filename=image002.png
                    try {
                        const url = new URL(src, window.location.origin);
                        const qFilename = url.searchParams.get('filename');
                        if (qFilename) inlineIdentifiers.add(qFilename);
                        // Extract JIRA attachment ID from path
                        const idMatch = src.match(/\/attachments\/([^/?#]+)/);
                        if (idMatch) inlineIdentifiers.add(idMatch[1]);
                    } catch {}
                });

                const nextAttachments = currentAttachments.filter(att => {
                    if (!att.isInline) return true; // Keep standard attachments always
                    const fileName = att.file?.name || att.name || '';
                    // Keep if the attachment filename, id, or proxy URL is still in the editor
                    return inlineIdentifiers.has(fileName) ||
                           inlineIdentifiers.has(att.id) ||
                           inlineImgs.some(img => {
                               const src = img.getAttribute('src') || '';
                               return src.includes(att.id) || (fileName && src.includes(encodeURIComponent(fileName)));
                           });
                });

                if (nextAttachments.length !== currentAttachments.length) {
                    onAttachmentsChangeRef.current(nextAttachments);
                }
            }

            // ── Mention trigger detection ──────────────────────────────
            if (!disableMentions) {
                const { from } = editor.state.selection;
                // Grab up to 100 chars before the cursor
                const textBefore = editor.state.doc.textBetween(
                    Math.max(from - 100, 0),
                    from
                );
                const atIndex = textBefore.lastIndexOf('@');

                /* istanbul ignore next -- ProseMirror caret/bounding-rect coordinates unavailable in JSDOM */
                if (atIndex !== -1) {
                    const afterAt = textBefore.slice(atIndex + 1);
                    // Only keep the mention active while the user is typing
                    // a single word (no spaces) after @.
                    if (/^[\w.-]*$/.test(afterAt)) {
                        setMentionActive(true);
                        setMentionQuery(afterAt);
                        fetchUsers(afterAt);

                        // Position the dropdown near the cursor.
                        try {
                            const coords = editor.view.coordsAtPos(from);
                            const wrapper = editorWrapperRef.current;
                            if (wrapper) {
                                const rect = wrapper.getBoundingClientRect();
                                setMentionPos({
                                    top: coords.bottom - rect.top + 4,
                                    left: Math.min(
                                        coords.left - rect.left,
                                        rect.width - 320
                                    ),
                                });
                            }
                        } catch {
                            // coordsAtPos can throw on edge cases — ignore.
                        }
                        return;
                    }
                }
            }
            // No valid @ pattern — close the dropdown.
            setMentionActive(false);
        },
        onFocus: ({ editor }) => {
            // If the content is exactly the placeholder instruction, clear it on focus
            if (editor.getHTML() === `<p>${placeholder}</p>` || editor.getHTML() === placeholder) {
                editor.commands.setContent('');
            }
        },
        onBlur: ({ editor }) => {
            // Blur handling if needed
        },
        editorProps: {
            attributes: {
                class: "p-4 min-h-[200px] prose dark:prose-invert prose-sm max-w-none focus:outline-none " +
                    "prose-p:my-2 prose-headings:mb-3 prose-headings:mt-4 " +
                    "prose-code:px-1.5 prose-code:py-0.5 prose-code:bg-muted prose-code:rounded prose-code:text-foreground prose-code:before:content-none prose-code:after:content-none " +
                    "prose-pre:bg-muted prose-pre:border prose-pre:border-border prose-pre:text-foreground prose-pre:p-3 prose-pre:rounded-md " +
                    "prose-blockquote:border-l-4 prose-blockquote:border-border prose-blockquote:text-muted-foreground prose-blockquote:not-italic prose-blockquote:pl-4 " +
                    "prose-a:text-brand-primary prose-a:no-underline hover:prose-a:underline " +
                    "prose-img:rounded-md prose-img:mt-2 prose-img:mb-2 "
            },
            handlePaste: (view, event) => {
                const items = event.clipboardData?.items;
                if (!items) return false;

                const imageFiles: File[] = [];
                for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    if (item.type.indexOf("image") !== -1) {
                        const file = item.getAsFile();
                        if (file) {
                            imageFiles.push(file);
                        }
                    } else if (item.kind === 'file') {
                        const file = item.getAsFile();
                        if (file && (file.type.indexOf("image") !== -1 || isHeicFile(file))) {
                            imageFiles.push(file);
                        }
                    }
                }

                if (imageFiles.length > 0) {
                    event.preventDefault();

                    const allowedFiles = filterBlockedFiles(imageFiles);
                    if (allowedFiles.length === 0) return true;

                    processInlineImages(allowedFiles).then((processed) => {
                        if (processed.length === 0) return;

                        // Insert into editor
                        const { schema } = view.state;
                        let tr = view.state.tr;
                        tr.deleteSelection();
                        let pos = tr.selection.from;
                        processed.forEach(p => {
                            const node = schema.nodes.image.create({
                                src: p.src,
                                alt: p.file.name
                            });
                            tr = tr.insert(pos, node);
                            pos += node.nodeSize;
                        });
                        view.dispatch(tr);
                    });
                    return true;
                }

                return false;
            },
            handleDrop: /* istanbul ignore next -- ProseMirror view.posAtCoords drop geometry unavailable in JSDOM */ (view, event, slice, moved) => {
                const files = event.dataTransfer?.files;
                if (!files || files.length === 0) return false;

                const fileList = Array.from(files);
                const imageFiles = fileList.filter(file => file.type.indexOf("image") !== -1 || isHeicFile(file));
                const nonImageFiles = fileList.filter(file => file.type.indexOf("image") === -1 && !isHeicFile(file));

                if (imageFiles.length === 0 && nonImageFiles.length === 0) return false;

                event.preventDefault();

                // 1. Handle non-image files synchronously (add to standard attachments)
                let nextAttachments = [...attachmentsRef.current];
                if (nonImageFiles.length > 0) {
                    const allowedNonImages = filterBlockedFiles(nonImageFiles);
                    allowedNonImages.forEach((file) => {
                        nextAttachments.push({
                            file,
                            id: Math.random().toString(36).substring(7),
                            isInline: false
                        });
                    });
                    onAttachmentsChangeRef.current(nextAttachments);
                }

                // 2. Handle image files asynchronously (insert into editor DOM)
                if (imageFiles.length > 0) {
                    const allowedImages = filterBlockedFiles(imageFiles);
                    processInlineImages(allowedImages).then((processed) => {
                        if (processed.length === 0) return;

                        // Insert images at drop coordinates
                        const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });
                        let pos = coordinates ? coordinates.pos : view.state.selection.from;
                        const { schema } = view.state;
                        let tr = view.state.tr;
                        processed.forEach(p => {
                            const node = schema.nodes.image.create({
                                src: p.src,
                                alt: p.file.name
                            });
                            tr = tr.insert(pos, node);
                            pos += node.nodeSize;
                        });
                        view.dispatch(tr);
                    });
                }

                return true;
            }
        }
    });

    React.useEffect(() => {
        if (!editor) return;
        // Sync editor content with the outer value if they differ (avoiding loops/cursor jumps)
        if (value !== editor.getHTML() && !(value === '' && editor.getHTML() === '<p></p>')) {
            editor.commands.setContent(value);
        }
    }, [value, editor]);

    // Close mention on click outside the dropdown.
    /* istanbul ignore next -- Mention popover only opens with ProseMirror caret geometry */
    useEffect(() => {
        if (!mentionActive) return;
        const handleClick = (e: MouseEvent) => {
            if (
                mentionListRef.current &&
                !mentionListRef.current.contains(e.target as Node)
            ) {
                closeMention();
            }
        };
        document.addEventListener('mousedown', handleClick);
        return () => document.removeEventListener('mousedown', handleClick);
    }, [mentionActive, closeMention]);

    /* istanbul ignore next -- Mention insertion only triggers when mention popover is open */
    const insertMention = useCallback(
        (option: MentionOption) => {
            if (!editor) return;

            const { from } = editor.state.selection;
            // Determine the exact start of the @query (@ + typed chars).
            const lookBack = Math.min(from, mentionQuery.length + 1); // +1 for '@'
            const start = from - lookBack;

            editor
                .chain()
                .focus()
                .deleteRange({ from: start, to: from })
                .insertContent({
                    type: 'mention',
                    attrs: {
                        'data-mention': option.username,
                        'data-user-id': option.id,
                        'data-user-name': option.name,
                    },
                })
                .insertContent(' ')
                .run();

            closeMention();
        },
        [editor, mentionQuery, closeMention]
    );

    const { showToast } = useToast();

    const filterBlockedFiles = (filesList: File[]): File[] => {
        const allowed: File[] = [];
        const blockedNames: string[] = [];

        filesList.forEach(file => {
            const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
            if (BLOCKED_EXTENSIONS.includes(ext)) {
                blockedNames.push(file.name);
            } else {
                allowed.push(file);
            }
        });

        if (blockedNames.length > 0) {
            showToast(`This file format is not supported. Please upload a different file type: ${blockedNames.join(', ')}`, 'error');
        }
        return allowed;
    };

    const isExactDuplicate = (f: File, existingAtts: Attachment[]) => {
        return existingAtts.some(att => {
            if (!att.file) return false;
            return (
                att.file.name === f.name &&
                att.file.size === f.size &&
                att.file.lastModified === f.lastModified
            );
        });
    };

    const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
        if (e.target.files) {
            const allowedFiles = filterBlockedFiles(Array.from(e.target.files));
            try {
                const processedFiles = await normalizeFilesForUpload(allowedFiles);
                const uniqueNewFiles: File[] = [];
                const duplicateNames: string[] = [];

                processedFiles.forEach(file => {
                    if (isExactDuplicate(file, attachments) || uniqueNewFiles.some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)) {
                        duplicateNames.push(file.name);
                    } else {
                        uniqueNewFiles.push(file);
                    }
                });

                if (duplicateNames.length > 0) {
                    showToast(`"${duplicateNames.join(', ')}" is already attached.`, 'info');
                }

                const newFiles = uniqueNewFiles.map(file => ({
                    file,
                    id: Math.random().toString(36).substring(7)
                }));
                if (newFiles.length > 0) {
                    onAttachmentsChange([...attachments, ...newFiles]);
                }
            } catch (err) {
                console.error('[RichTextEditor] Failed to process selected files:', err);
                showToast('Failed to process attached files. Please try again.', 'error');
            }
        }
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
    };

    const removeAttachment = (id: string) => {
        onAttachmentsChange(attachments.filter(att => att.id !== id));
    };

    // Drag and drop handlers
    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(true);
    };

    const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        // Only set to false if we're leaving the editor wrapper entirely
        if (e.currentTarget === editorWrapperRef.current) {
            setIsDragOver(false);
        }
    };

    const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
        setIsDragOver(false);
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();

        if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;

        const allowedFiles = filterBlockedFiles(Array.from(e.dataTransfer.files));
        try {
            const processedFiles = await normalizeFilesForUpload(allowedFiles);
            const uniqueNewFiles: File[] = [];
            const duplicateNames: string[] = [];

            processedFiles.forEach(file => {
                if (isExactDuplicate(file, attachments) || uniqueNewFiles.some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)) {
                    duplicateNames.push(file.name);
                } else {
                    uniqueNewFiles.push(file);
                }
            });

            if (duplicateNames.length > 0) {
                showToast(`"${duplicateNames.join(', ')}" is already attached.`, 'info');
            }

            const newFiles = uniqueNewFiles.map(file => ({
                file,
                id: Math.random().toString(36).substring(7)
            }));
            if (newFiles.length > 0) {
                onAttachmentsChange([...attachments, ...newFiles]);
            }
        } catch (err) {
            console.error('[RichTextEditor] Failed to process dropped files:', err);
            showToast('Failed to process dropped files. Please try again.', 'error');
        }
    };

    return (
        <div className={`flex flex-col bg-card shadow-sm focus-within:ring-1 focus-within:ring-brand-primary focus-within:border-brand-primary transition-all ${isFullscreen
            ? 'fixed inset-0 z-50 rounded-none w-full h-full'
            : 'border border-border rounded-lg'
            }`}>
            {/* Formatting Toolbar */}
            <EditorToolbar
                editor={editor}
                isFullscreen={isFullscreen}
                onToggleFullscreen={() => setIsFullscreen(!isFullscreen)}
                attachments={attachments}
                onAttachmentsChange={onAttachmentsChange}
            />

            {/* Editor Area */}
            <div
                ref={editorWrapperRef}
                className={`relative w-full bg-card cursor-text ${isFullscreen ? 'flex-grow overflow-y-auto' : ''} ${hideAttachments ? 'rounded-b-lg' : ''} ${isDragOver ? 'bg-brand-primary/5 border-2 border-brand-primary border-dashed' : ''}`}
                onClick={() => editor?.commands.focus()}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
            >
                <style dangerouslySetInnerHTML={{
                    __html: `
                    ul[data-type="taskList"] { list-style: none; padding: 0; }
                    ul[data-type="taskList"] p { margin: 0; }
                    li[data-type="taskItem"] { display: flex; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.2rem; }
                    li[data-type="taskItem"] > label { flex-shrink: 0; user-select: none; display: flex; margin-top: 0.25rem; }
                    li[data-type="taskItem"] > label > input { accent-color: #EC4899; cursor: pointer; }
                    li[data-type="taskItem"] > div { flex: 1 1 auto; }
                    .ProseMirror-selectednode { outline: 2px solid #EC4899; }
                    /* Ensure custom text colors inside bold, italic, underline inherit properly */
                    .ProseMirror [style*="color"] strong,
                    .ProseMirror [style*="color"] em,
                    .ProseMirror [style*="color"] u,
                    .ProseMirror [style*="color"] del,
                    .ProseMirror [style*="color"] code {
                        color: inherit !important;
                    }
                    /* Mention pill styling */
                    .mention-pill {
                        display: inline;
                        padding: 0.1rem 0.5rem;
                        margin: 0 0.1rem;
                        border-radius: 9999px;
                        background-color: rgba(59,130,246,0.12);
                        color: #3b82f6;
                        font-weight: 500;
                        font-size: 0.875rem;
                        white-space: nowrap;
                        user-select: none;
                        cursor: default;
                        transition: background-color 150ms;
                    }
                    .mention-pill:hover { background-color: rgba(59,130,246,0.22); }
                `}} />

                {/* Mention dropdown — only visible when user is in an @mention flow */}
                {mentionActive && mentionPos && (
                    <div
                        className=""
                        style={{ top: mentionPos.top, left: mentionPos.left }}
                    >
                        <MentionList
                            ref={mentionListRef}
                            items={users}
                            command={insertMention}
                            loading={suggestionsLoading}
                            onClose={closeMention}
                        />
                    </div>
                )}

                <EditorContent editor={editor} />
            </div>

            {/* Drag and Drop Overlay */}
            {isDragOver && (
                <div className="absolute inset-0 pointer-events-none z-40 flex items-center justify-center bg-brand-primary/5 border-2 border-dashed border-brand-primary rounded-lg">
                    <div className="flex flex-col items-center gap-2 text-center">
                        <Paperclip className="w-8 h-8 text-brand-primary" />
                        <div className="text-sm font-semibold text-brand-primary">Drop files to attach</div>
                    </div>
                </div>
            )}

            {/* Attachments Footer Area */}
            {!hideAttachments && (
                <div className="border-t border-border bg-neutral-10 p-2 sm:px-4 rounded-b-lg">
                    {attachments.filter(att => !att.isInline).length > 0 && (
                        <div className="mb-3 space-y-2 max-h-[240px] overflow-y-auto custom-scrollbar pr-1">
                            <h4 className="text-xs font-semibold text-neutral-500 uppercase tracking-wider sticky top-0 bg-muted py-1 z-10">Attached Files ({attachments.filter(att => !att.isInline).length})</h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 pb-1">
                                {attachments.filter(att => !att.isInline).map((att) => (
                                    <div key={att.id} className="flex items-center justify-between bg-card border border-border rounded-md p-2 group shadow-sm transition-shadow hover:shadow">
                                        <div className="flex items-center space-x-2 overflow-hidden">
                                            <Paperclip className="w-4 h-4 text-neutral-400 flex-shrink-0" />
                                            <div className="flex flex-col min-w-0">
                                                <span className="text-sm font-medium text-foreground truncate">{att.file?.name || att.name}</span>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => removeAttachment(att.id)}
                                            className="p-1 text-neutral-400 hover:text-status-danger hover:bg-status-danger/10 rounded transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                                            title="Remove attachment"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="flex items-center">
                        <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileChange}
                            className="hidden"
                            multiple
                        />
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="flex items-center space-x-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors px-2 py-1.5 rounded hover:bg-neutral-20"
                        >
                            <Paperclip className="w-4 h-4" />
                            <span>Attach files</span>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
