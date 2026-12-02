/**
 * Mention suggestion dropdown component for @mention autocomplete.
 *
 * Keyboard handling (ArrowUp/Down, Enter, Tab, Esc) is managed via a global
 * document listener so that keystrokes inside the Tiptap editor are captured.
 * The parent (RichTextEditor) controls visibility — this component only adds
 * the listener while it is mounted.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { Users, AtSign } from 'lucide-react';

export interface MentionOption {
    id: string;
    name: string;
    username: string;
    avatar?: string;
    /** Always a string (empty string when no email is available). */
    email: string;
}

interface MentionListProps {
    items: MentionOption[];
    command: (item: MentionOption) => void;
    loading?: boolean;
    onClose?: () => void;
}

export const MentionList = React.forwardRef<HTMLDivElement, MentionListProps>(
    ({ items, command, loading = false, onClose }, ref) => {
        const [selectedIndex, setSelectedIndex] = useState(0);

        // Reset selected index when items change.
        useEffect(() => {
            setSelectedIndex(0);
        }, [items]);

        const selectItem = useCallback(
            (index: number) => {
                const item = items[index];
                if (item) {
                    command(item);
                }
            },
            [items, command]
        );

        useEffect(() => {
            const handleKeyDown = (event: KeyboardEvent) => {
                switch (event.key) {
                    case 'ArrowUp':
                        setSelectedIndex((prev) =>
                            prev > 0 ? prev - 1 : items.length - 1
                        );
                        event.preventDefault();
                        break;
                    case 'ArrowDown':
                        setSelectedIndex((prev) =>
                            prev < items.length - 1 ? prev + 1 : 0
                        );
                        event.preventDefault();
                        break;
                    case 'Enter':
                    case 'Tab':
                        selectItem(selectedIndex);
                        event.preventDefault();
                        break;
                    case 'Escape':
                        onClose?.();
                        event.preventDefault();
                        break;
                    default:
                        break;
                }
            };

            document.addEventListener('keydown', handleKeyDown);
            return () => document.removeEventListener('keydown', handleKeyDown);
        }, [items.length, selectedIndex, selectItem, onClose]);

        if (loading) {
            return (
                <div
                    ref={ref}
                    className="bg-card border border-border rounded-md shadow-lg p-4 min-w-[300px] max-w-[400px]"
                >
                    <div className="flex items-center justify-center gap-2 text-muted-foreground">
                        <div className="w-4 h-4 border-2 border-muted-foreground border-t-brand-primary rounded-full animate-spin" />
                        <span className="text-sm">Loading users...</span>
                    </div>
                </div>
            );
        }

        if (items.length === 0) {
            return (
                <div
                    ref={ref}
                    className="bg-card border border-border rounded-md shadow-lg p-4 min-w-[300px] max-w-[400px]"
                >
                    <div className="flex items-center gap-2 text-muted-foreground text-sm">
                        <AtSign className="w-4 h-4" />
                        <span>No users found</span>
                    </div>
                </div>
            );
        }

        return (
            <div
                ref={ref}
                className="bg-card border border-border rounded-md shadow-lg overflow-hidden min-w-[280px] max-w-[400px] max-h-[300px] overflow-y-auto"
            >
                <div className="px-3 py-1.5 border-b border-border bg-muted/50">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Mention a user
                    </span>
                </div>
                {items.map((item, index) => (
                    <button
                        key={item.id}
                        type="button"
                        onClick={() => selectItem(index)}
                        onMouseEnter={() => setSelectedIndex(index)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors border-0 cursor-pointer ${
                            index === selectedIndex
                                ? 'bg-brand-primary/10'
                                : 'hover:bg-muted'
                        }`}
                    >
                        {item.avatar ? (
                            <img
                                src={item.avatar}
                                alt={item.name}
                                className="w-8 h-8 rounded-full object-cover flex-shrink-0"
                            />
                        ) : (
                            <div className="w-8 h-8 rounded-full bg-brand-primary/20 flex items-center justify-center flex-shrink-0">
                                <span className="text-brand-primary text-sm font-semibold">
                                    {item.name.charAt(0).toUpperCase()}
                                </span>
                            </div>
                        )}
                        <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium text-foreground truncate">
                                {item.name}
                            </div>
                            <div className="text-xs text-muted-foreground truncate">
                                @{item.username}
                                {item.email && (
                                    <span className="ml-1 text-muted-foreground/70">
                                        · {item.email}
                                    </span>
                                )}
                            </div>
                        </div>
                    </button>
                ))}
            </div>
        );
    }
);

MentionList.displayName = 'MentionList';
