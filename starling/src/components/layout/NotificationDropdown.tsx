import React from 'react';
import { Bell } from 'lucide-react';
import { Dropdown } from '@/components/ui';

const notifications = [
    { id: 1, title: 'New ticket assigned: #1234', timestamp: '2 mins ago' },
    { id: 2, title: 'Customer replied to #1230', timestamp: '1 hour ago' },
    { id: 3, title: 'Meeting starts in 15 mins', timestamp: '2 hours ago' },
    { id: 4, title: 'New product update available', timestamp: '5 hours ago' },
    { id: 5, title: 'Weekly report is ready', timestamp: 'Yesterday' },
];

export function NotificationDropdown() {
    const trigger = (
        <div className="p-2 text-neutral-500 hover:text-neutral-700 hover:bg-neutral-10 rounded-full transition-colors relative">
            <Bell className="w-6 h-6" />
            <span className="absolute top-2 right-2 w-2 h-2 bg-brand-primary/100 rounded-full border-2 border-border"></span>
        </div>
    );

    const header = (
        <div className="p-4 flex justify-between items-center">
            <h3 className="font-bold text-neutral-900 text-sm">Notifications</h3>
            <button className="text-[10px] text-brand-primary font-bold uppercase tracking-wider hover:underline">
                Mark all as read
            </button>
        </div>
    );

    const footer = (
        <div className="p-3 bg-neutral-50/50 text-center">
            <button className="text-xs text-neutral-500 font-bold hover:text-neutral-700">
                View all notifications
            </button>
        </div>
    );

    return (
        <Dropdown 
            trigger={trigger} 
            header={header} 
            footer={footer} 
            width="w-80" 
            align="right"
        >
            <div className="max-h-[400px] overflow-y-auto">
                {notifications.map((notification) => (
                    <div
                        key={notification.id}
                        className="p-4 border-b border-border last:border-0 hover:bg-neutral-10 transition-colors cursor-pointer"
                    >
                        <p className="text-sm text-neutral-800 font-medium mb-1">{notification.title}</p>
                        <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">{notification.timestamp}</p>
                    </div>
                ))}
            </div>
        </Dropdown>
    );
}
