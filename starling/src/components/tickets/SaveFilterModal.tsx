import React, { useState } from 'react';
import { Modal, Input, Button, Flex } from '@/components/ui';

interface SaveFilterModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (name: string) => Promise<void>;
    hasActiveFilters?: boolean;
}

export function SaveFilterModal({ isOpen, onClose, onSave, hasActiveFilters = false }: SaveFilterModalProps) {
    const [name, setName] = useState('');
    const [isSaving, setIsSaving] = useState(false);

    const handleSave = async () => {
        if (!name.trim()) return;
        setIsSaving(true);
        try {
            await onSave(name.trim());
            setName('');
            onClose();
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Save Filter">
            <div className="space-y-4 pt-2">
                <p className="text-xs text-neutral-500 dark:text-neutral-400 px-4 -mt-1">
                    Give your current filter combination a name so you can quickly re-apply it later from <strong>Saved Filters</strong>.
                </p>
                <div className="bg-card px-4 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-brand-primary/40">
                    <Input
                        label="Filter Name"
                        placeholder="e.g. Critical Open Tickets"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        autoFocus
                    />
                </div>
                <Flex justify="end" gap="sm" className='p-4 bg-neutral-50 border-t border-border flex justify-end gap-2'>
                    <Button variant="ghost" onClick={onClose} disabled={isSaving}>
                        Cancel
                    </Button>

                    <Button variant="primary" onClick={handleSave} isLoading={isSaving} disabled={!name.trim() || !hasActiveFilters}>
                        Save
                    </Button>

                </Flex>
            </div>
        </Modal>
    );
}
