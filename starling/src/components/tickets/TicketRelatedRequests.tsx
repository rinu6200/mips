import React, { useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent, Space, ListItem, Modal, Button } from '@/components/ui';
import { ExternalLink } from 'lucide-react';
import { TicketData } from './types';
import { CreateLinkedRequestModal } from './CreateLinkedRequestModal';

export const MOCK_RELATED_REQUESTS = [
    { id: "MIPS-123", title: "User login failing on production", description: "Users are reporting that they cannot log in...", issueType: "Bug", status: "In Progress", priority: "Critical", dateCreated: "2023-10-25" },
    { id: "MIPS-124", title: "API timeout on dashboard load", description: "Dashboard is loading very slowly due to API timeouts...", issueType: "Bug", status: "Open", priority: "High", dateCreated: "2023-10-26" },
    { id: "MIPS-125", title: "Update core dependencies", description: "We need to update React and Tailwind to the latest versions...", issueType: "Task", status: "Done", priority: "Medium", dateCreated: "2023-10-20" },
    { id: "MIPS-126", title: "UI styling broken on mobile view", description: "The navigation bar overflows on screens smaller than 375px.", issueType: "Bug", status: "Open", priority: "Medium", dateCreated: "2023-10-27" },
    { id: "MIPS-127", title: "UI styling broken on tablet view", description: "The layout breaks on tablet view.", issueType: "Bug", status: "Open", priority: "Low", dateCreated: "2023-10-28" },
    { id: "MIPS-128", title: "UI styling broken on desktop view", description: "The layout breaks on desktop view.", issueType: "Bug", status: "Open", priority: "Low", dateCreated: "2023-10-28" },
];

export const TicketRelatedRequests = ({ ticket }: { ticket: TicketData }) => {
    const [selectedRelatedRequest, setSelectedRelatedRequest] = useState<any>(null);
    const [isCreateLinkedModalOpen, setIsCreateLinkedModalOpen] = useState(false);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Related Requests ({ticket.insights.relatedTickets})</CardTitle>
                <Button variant="outline" onClick={() => setIsCreateLinkedModalOpen(true)}>Create Linked Request</Button>
            </CardHeader>
            <CardContent>
                <Space direction="vertical" size="sm" fullWidth>
                    {MOCK_RELATED_REQUESTS.map((req) => (
                        <ListItem
                            key={req.id}
                            icon={ExternalLink}
                            iconBgColor="bg-brand-primary/10"
                            iconColor="text-brand-primary"
                            title={req.id}
                            description={req.title}
                            spacing="compact"
                            variant="divider"
                            className="!px-4 !py-3 border rounded-xl cursor-pointer hover:border-brand-primary/50 transition-colors"
                            onClick={() => setSelectedRelatedRequest(req)}
                        />
                    ))}
                </Space>
            </CardContent>

            <CreateLinkedRequestModal
                isOpen={isCreateLinkedModalOpen}
                onClose={() => setIsCreateLinkedModalOpen(false)}
                ticketKey={ticket.id}
            />

            <Modal
                isOpen={!!selectedRelatedRequest}
                onClose={() => setSelectedRelatedRequest(null)}
                title={selectedRelatedRequest?.id}
            >
                {selectedRelatedRequest && (
                    <div className="p-6 space-y-6">
                        <div>
                            <h3 className="text-sm font-bold text-neutral-500 uppercase tracking-wider mb-2">Summary</h3>
                            <p className="text-neutral-900 font-medium">{selectedRelatedRequest.title}</p>
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-neutral-500 uppercase tracking-wider mb-2">Description</h3>
                            <p className="text-neutral-700 whitespace-pre-wrap leading-relaxed">{selectedRelatedRequest.description}</p>
                        </div>
                    </div>
                )}
            </Modal>
        </Card>
    );
};
