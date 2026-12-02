import React from "react";

interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
    children: React.ReactNode;
}

export const Table: React.FC<TableProps> = ({ children, className = "", ...props }) => (
    <div className="overflow-x-auto">
        <table className={`w-full text-left text-sm border-collapse ${className}`} {...props}>
            {children}
        </table>
    </div>
);

export const THead: React.FC<React.TableHTMLAttributes<HTMLTableSectionElement>> = ({
    children,
    className = "",
    ...props
}) => (
    <thead className={`bg-neutral-100/80 dark:bg-neutral-800/80 border-b border-border ${className}`} {...props}>
        {children}
    </thead>
);

export const TBody: React.FC<React.TableHTMLAttributes<HTMLTableSectionElement>> = ({
    children,
    className = "",
    ...props
}) => (
    <tbody className={`divide-y divide-border bg-card ${className}`} {...props}>
        {children}
    </tbody>
);

export const TH: React.FC<{
    children?: React.ReactNode;
    className?: string;
    align?: "left" | "center" | "right";
    colSpan?: number;
    rowSpan?: number;
    onClick?: (e: React.MouseEvent) => void;
    style?: React.CSSProperties;
    variant?: "default" | "condensed" | "rowBorder";
}> = ({
    children,
    className = "",
    align = "left",
    colSpan,
    rowSpan,
    onClick,
    style,
    variant = "default"
}) => {
        const alignStyles = {
            left: "text-left",
            center: "text-center",
            right: "text-right",
        };
        const paddingStyles = variant === "condensed" ? "px-2 py-2.5" : "px-3 py-2.5";
        const borderStyles = variant === "rowBorder" ? "border-b border-border/40" : "border-b border-border/60";
        return (
            <th
                colSpan={colSpan}
                rowSpan={rowSpan}
                onClick={onClick}
                style={style}
                className={`${paddingStyles} text-xs font-semibold text-neutral-600 dark:text-neutral-300 uppercase tracking-wider ${borderStyles} whitespace-nowrap truncate ${alignStyles[align]} ${className} ${onClick ? "cursor-pointer select-none" : ""}`}
            >
                {children}
            </th>
        );
    };

export const TD: React.FC<{
    children?: React.ReactNode;
    className?: string;
    align?: "left" | "center" | "right";
    colSpan?: number;
    rowSpan?: number;
    onClick?: (e: React.MouseEvent) => void;
    style?: React.CSSProperties;
    variant?: "default" | "condensed" | "rowBorder";
}> = ({
    children,
    className = "",
    align = "left",
    colSpan,
    rowSpan,
    onClick,
    style,
    variant = "default"
}) => {
        const alignStyles = {
            left: "text-left",
            center: "text-center",
            right: "text-right",
        };
        const paddingStyles = variant === "condensed" ? "px-2 py-1" : "px-3 py-2.5";
        const borderStyles = variant === "rowBorder" ? "border-b border-border/40" : "border-r border-border/40 border-b border-border/40";
        return (
            <td
                colSpan={colSpan}
                rowSpan={rowSpan}
                onClick={onClick}
                style={style}
                className={`${paddingStyles} text-sm text-foreground ${borderStyles} whitespace-nowrap truncate ${alignStyles[align]} ${className} ${onClick ? "cursor-pointer" : ""}`}
            >
                {children}
            </td>
        );
    };

export const TR: React.FC<{
    children: React.ReactNode;
    className?: string;
    onClick?: (e: React.MouseEvent) => void
}> = ({
    children,
    className = "",
    onClick
}) => (
        <tr
            onClick={onClick}
            className={`transition-colors hover:bg-neutral-10 dark:hover:bg-neutral-50 ${onClick ? "cursor-pointer" : ""} ${className}`}
        >
            {children}
        </tr>
    );

