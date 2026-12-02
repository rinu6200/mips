/**
 * Tiptap Node extension for @mentions.
 *
 * We use a Node (Atomic) rather than a Mark because it's much more reliable
 * for "pills". It ensures the mention is treated as a single unit that
 * can be deleted atomically and doesn't interfere with typing on the same line.
 */
import { Node, mergeAttributes } from '@tiptap/core';

export interface MentionNodeAttrs {
    id: string;
    username: string;
    label: string;
}

export const MentionNode = Node.create({
    name: 'mention',

    group: 'inline',
    inline: true,
    selectable: false,
    atom: true,

    addAttributes() {
        return {
            'data-user-id': {
                default: null,
                parseHTML: (element) => element.getAttribute('data-user-id'),
                renderHTML: (attributes) => ({
                    'data-user-id': attributes['data-user-id'],
                }),
            },
            'data-mention': {
                default: null,
                parseHTML: (element) => element.getAttribute('data-mention'),
                renderHTML: (attributes) => ({
                    'data-mention': attributes['data-mention'],
                }),
            },
            'data-user-name': {
                default: null,
                parseHTML: (element) => element.getAttribute('data-user-name'),
                renderHTML: (attributes) => ({
                    'data-user-name': attributes['data-user-name'],
                }),
            },
        };
    },

    parseHTML() {
        return [
            {
                tag: 'span[data-mention]',
            },
        ];
    },

    renderHTML({ HTMLAttributes, node }) {
        return [
            'span',
            mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
                class: 'mention-pill',
                'data-mention': HTMLAttributes['data-mention'],
                'data-user-id': HTMLAttributes['data-user-id'],
                'data-user-name': HTMLAttributes['data-user-name'],
            }),
            `@${HTMLAttributes['data-mention'] || 'user'}`,
        ];
    },

    renderText({ node }) {
        return `@${node.attrs['data-mention']}`;
    },
});
