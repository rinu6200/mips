"use client";
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import Image from '@tiptap/extension-image';

export const ResizableImageComponent = ({ node, updateAttributes, selected }: any) => {
    const [isResizing, setIsResizing] = useState(false);
    const [aspectRatio, setAspectRatio] = useState(1);
    const imgRef = useRef<HTMLImageElement>(null);

    useEffect(() => {
        if (!imgRef.current) return;
        const img = imgRef.current;
        const handleLoad = () => {
            setAspectRatio(img.naturalWidth / img.naturalHeight);
        };
        if (img.complete) {
            handleLoad();
        } else {
            img.addEventListener('load', handleLoad);
        }
        return () => img.removeEventListener('load', handleLoad);
    }, []);

    const onMouseDown = (event: React.MouseEvent, direction: string) => {
        event.preventDefault();
        setIsResizing(true);

        const startX = event.clientX;
        const startWidth = imgRef.current?.offsetWidth || 0;

        const onMouseMove = (moveEvent: MouseEvent) => {
            const currentX = moveEvent.clientX;
            const diffX = currentX - startX;

            // For simplicity, we just use DiffX to adjust width
            // And use aspect ratio for height maintenance
            const newWidth = Math.max(50, startWidth + (direction.includes('right') ? diffX : -diffX));
            updateAttributes({
                width: newWidth,
                height: Math.round(newWidth / aspectRatio)
            });
        };

        const onMouseUp = () => {
            setIsResizing(false);
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
    };

    return (
        <NodeViewWrapper className="inline-block relative group select-none">
            <div
                className={`relative inline-block transition-shadow duration-200 ${selected || isResizing ? 'ring-2 ring-blue-500 rounded-sm shadow-lg' : 'hover:ring-1 hover:ring-neutral-300'}`}
                style={{
                    width: node.attrs.width ? `${node.attrs.width}px` : 'auto',
                    height: node.attrs.height ? `${node.attrs.height}px` : 'auto',
                    maxWidth: '100%'
                }}
            >
                <img
                    ref={imgRef}
                    src={node.attrs.src}
                    alt={node.attrs.alt}
                    title={node.attrs.title}
                    className="block rounded-sm pointer-events-none"
                    style={{ width: '100%', height: '100%' }}
                />

                {/* Resize Handles */}
                {(selected || isResizing) && (
                    <>
                        <div
                            className="absolute -bottom-1 -right-1 w-3 h-3 bg-blue-600 border border-white rounded-full cursor-nwse-resize z-20 hover:scale-125 transition-transform"
                            onMouseDown={(e) => onMouseDown(e, 'bottom-right')}
                        />
                        <div
                            className="absolute -bottom-1 -left-1 w-3 h-3 bg-blue-600 border border-white rounded-full cursor-nesw-resize z-20 hover:scale-125 transition-transform"
                            onMouseDown={(e) => onMouseDown(e, 'bottom-left')}
                        />
                        <div
                            className="absolute -top-1 -right-1 w-3 h-3 bg-blue-600 border border-white rounded-full cursor-nesw-resize z-20 hover:scale-125 transition-transform"
                            onMouseDown={(e) => onMouseDown(e, 'top-right')}
                        />
                        <div
                            className="absolute -top-1 -left-1 w-3 h-3 bg-blue-600 border border-white rounded-full cursor-nwse-resize z-20 hover:scale-125 transition-transform"
                            onMouseDown={(e) => onMouseDown(e, 'top-left')}
                        />
                    </>
                )}

                {/* Dimension Overlay */}
                {isResizing && (
                    <div className="absolute top-2 left-2 bg-blue-600 text-white text-[10px] px-1.5 py-0.5 rounded shadow-sm opacity-90 font-mono">
                        {Math.round(node.attrs.width)}x{Math.round(node.attrs.height)}
                    </div>
                )}
            </div>
        </NodeViewWrapper>
    );
};

export const ResizableImage = Image.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            alt: {
                default: null,
                renderHTML: attributes => {
                    return {
                        alt: attributes.alt,
                    };
                },
            },
            width: {
                default: null,
                parseHTML: element => element.getAttribute('width') || element.style.width || null,
                renderHTML: attributes => {
                    return {
                        width: attributes.width,
                    };
                },
            },
            height: {
                default: null,
                parseHTML: element => element.getAttribute('height') || element.style.height || null,
                renderHTML: attributes => {
                    return {
                        height: attributes.height,
                    };
                },
            },
        };
    },

    addNodeView() {
        return ReactNodeViewRenderer(ResizableImageComponent);
    },
});
