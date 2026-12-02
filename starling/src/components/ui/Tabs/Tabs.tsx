import React from "react";

interface Tab {
    id: string;
    label: string;
    count?: number;
    showDot?: boolean;
}

interface TabsProps {
    tabs: Tab[] | string[];
    activeTab: string;
    onTabChange: (id: string) => void;
    variant?: "pills" | "underline";
    className?: string;
    containerClassName?: string;
}

export const Tabs: React.FC<TabsProps> = ({
    tabs,
    activeTab,
    onTabChange,
    variant = "pills",
    className = "",
    containerClassName = ""
}) => {
    const normalizedTabs: Tab[] = typeof tabs[0] === 'string'
        ? (tabs as string[]).map(t => ({ id: t, label: t, count: undefined }))
        : (tabs as Tab[]);

    if (variant === "underline") {
        return (
            <div className={`flex gap-8 overflow-x-auto overflow-y-hidden no-scrollbar border-b border-border mb-2 ${containerClassName}`}>
                {normalizedTabs.map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => onTabChange(tab.id)}
                        className={`
 pt-3 pb-4 border-b-2 text-sm font-medium transition-colors whitespace-nowrap -mb-[1px]
 ${activeTab === tab.id
                                ? "border-brand-primary text-brand-primary"
                                : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
                            }
 ${className}
 `}
                    >
                        <span className="inline-flex items-center gap-1.5">
                            {tab.label}
                            {tab.showDot && (
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                            )}
                        </span>
                        {tab.count !== undefined && (
                            <span className="ml-2 opacity-60">({tab.count})</span>
                        )}
                    </button>
                ))}
            </div>
        );
    }

    return (
        <div className={`flex gap-2 overflow-x-auto no-scrollbar pb-1 -mb-1 ${containerClassName}`}>
            {normalizedTabs.map((tab) => (
                <button
                    key={tab.id}
                    onClick={() => onTabChange(tab.id)}
                    className={`
 px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-2 whitespace-nowrap shrink-0
 ${activeTab === tab.id
                            ? "bg-brand-primary text-white shadow-sm"
                            : "bg-muted text-muted-foreground hover:bg-neutral-100 dark:hover:bg-neutral-200"
                        }
 ${className}
 `}
                >
                    <span className="inline-flex items-center gap-1.5">
                        {tab.label}
                        {tab.showDot && (
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                        )}
                    </span>
                    {tab.count !== undefined && (
                        <span
                            className={`
 px-1.5 py-0.5 rounded-full text-[10px] font-bold
 ${activeTab === tab.id ? "bg-card/20 text-white" : "bg-muted text-muted-foreground"}
 `}
                        >
                            {tab.count}
                        </span>
                    )}
                </button>
            ))}
        </div>
    );
};
