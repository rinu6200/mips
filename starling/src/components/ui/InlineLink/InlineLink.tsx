import React from 'react';

interface InlineLinkProps extends React.HTMLAttributes<HTMLButtonElement> {
 children: React.ReactNode;
 href?: string;
 target?: string;
 rel?: string;
 className?: string;
 size?: 'sm' | 'md';
}

/**
 * InlineLink — a styled inline link used across the app.
 * Renders as a <button> by default (when no `href` is provided) or wraps
 * an <a> tag when `href` is supplied. Always applies the brand primary colour,
 * underline decoration, and a hover transition.
 */
export const InlineLink: React.FC<InlineLinkProps> = ({
 children,
 href,
 target,
 rel,
 className = '',
 size = 'sm',
 onClick,
 ...props
}) => {
 const sizeClass = size === 'md' ? 'text-[13px] font-bold' : 'text-sm font-medium';
 const base = `inline-flex items-center ${sizeClass} text-brand-primary underline hover:opacity-80 transition-opacity cursor-pointer bg-transparent border-0 p-0 ${className}`;

 if (href && href !== '#') {
  const resolvedRel = rel || (target === '_blank' ? 'noopener noreferrer' : undefined);

  return (
  <a href={href} target={target} rel={resolvedRel} className={base} {...(props as any)}>
  {children}
  </a>
  );
 }

 return (
 <button type="button" className={base} onClick={onClick} {...props}>
 {children}
 </button>
 );
};
