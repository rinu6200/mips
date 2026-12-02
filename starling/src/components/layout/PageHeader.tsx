import React, { useState, useEffect } from 'react';

export function TitleMain({ children, className = "" }: { children: React.ReactNode; className?: string }) {
    return <div className={`flex flex-col gap-1 ${className}`}>{children}</div>;
}

export function ActionRight({ children, className = "" }: { children: React.ReactNode; className?: string }) {
    return <div className={`flex items-center gap-3 shrink-0 ${className}`}>{children}</div>;
}

export function PageHeader({
    children,
    className = "px-4 sm:px-8 py-4 md:py-6",
    containerClassName = "border-b border-border",
    sticky = false
}: {
    children: React.ReactNode;
    className?: string;
    containerClassName?: string;
    sticky?: boolean;
}) {
    const [scrolled, setScrolled] = useState(false);

    useEffect(() => {
        if (!sticky) return;

        const handleScroll = () => {
            setScrolled(window.scrollY > 20);
        };

        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, [sticky]);

    const isStructured = React.Children.toArray(children).some(
        (child) => React.isValidElement(child) && (child.type === TitleMain || child.type === ActionRight)
    );

    const isScrolled = sticky && scrolled;

    return (
        <header className={`
            ${sticky ? 'sticky top-0 z-30 transition-all duration-300 ' : ''}
            ${isScrolled ? 'bg-card/80 dark:bg-background/80 backdrop-blur-md shadow-sm border-b border-border dark:border-border ' : 'bg-transparent '}
            ${!isScrolled && sticky ? 'border-transparent ' : ''}
            ${containerClassName}
        `}>
            <div className={`
                mx-auto transition-all duration-300
                ${isScrolled ? 'py-2 md:py-3 ' : 'py-4 md:py-6 '}
                ${className.replace(/py-\d+|md:py-\d+/g, '')}
            `}>
                {isStructured ? (
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 w-full">
                        {children}
                    </div>
                ) : (
                    children
                )}
            </div>
        </header>
    );
}
