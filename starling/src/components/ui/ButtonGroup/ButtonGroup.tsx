import React from "react";

interface ButtonGroupProps {
 children: React.ReactNode;
 /** Custom classes for the container */
 className?: string;
 /** Space between buttons, defaults to gap-3 */
 gap?: number;
 /** Responsive margin on left, defaults to ml-0 md:ml-4 */
 marginLeft?: boolean;
}

/**
 * Reusable ButtonGroup component to align and space multiple buttons or dropdowns.
 */
export const ButtonGroup: React.FC<ButtonGroupProps> = ({ 
 children, 
 className = "",
 marginLeft = true
}) => {
 return (
 <div className={`
 flex flex-wrap items-center gap-3 flex-shrink-0
 ${marginLeft ? "ml-0 md:ml-4 md:flex-nowrap" : ""}
 ${className}
 `}>
 {children}
 </div>
 );
};
