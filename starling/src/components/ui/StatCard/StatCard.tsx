import React from "react";
import { LucideIcon } from "lucide-react";
import { Card, CardContent } from "../Card/Card";
import { Heading, Text } from "../Typography/Typography";
import { Flex } from "../Flex/Flex";

export interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  variant?: "primary" | "success" | "warning" | "danger" | "info" | "neutral";
  description?: string;
  trend?: {
    value: string;
    isUp?: boolean;
  };
  onClick?: () => void;
  className?: string;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  icon: Icon,
  variant = "neutral",
  description,
  trend,
  onClick,
  className = "",
}) => {
  const variantStyles = {
    primary: "bg-brand-primary/10 text-brand-primary ring-brand-primary/20",
    success: "bg-status-success/10 text-status-success ring-status-success/20",
    warning: "bg-status-warning/10 text-status-warning ring-status-warning/20",
    danger: "bg-status-danger/10 text-status-danger ring-status-danger/20",
    info: "bg-status-info/10 text-status-info ring-status-info/20",
    neutral: "bg-neutral-100 text-neutral-600 ring-neutral-200",
  };

  const iconBgStyles = {
    primary: "bg-brand-primary/10 group-hover:bg-brand-primary/20",
    success: "bg-status-success/10 group-hover:bg-status-success/20",
    warning: "bg-status-warning/10 group-hover:bg-status-warning/20",
    danger: "bg-status-danger/10 group-hover:bg-status-danger/20",
    info: "bg-status-info/10 group-hover:bg-status-info/20",
    neutral: "bg-neutral-100 group-hover:bg-neutral-200",
  };

  return (
    <Card
      onClick={onClick}
      className={`hover:shadow-md transition-all duration-300 group cursor-default ${onClick ? 'cursor-pointer active:scale-[0.98]' : ''} ${className}`}
    >
      <CardContent>
        <Flex align="center" justify="between">
          <div className="space-y-1">
            <Text
              variant="muted"
              size="xs"
              className="uppercase font-bold tracking-widest block mb-1 opacity-70"
            >
              {label}
            </Text>
            <div className="flex items-baseline gap-2">
              <Heading
                level={2}
                className={`transition-colors font-black ${variant === 'primary' ? 'group-hover:text-brand-primary' : ''}`}
              >
                {value}
              </Heading>
              {trend && (
                <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-lg border uppercase tracking-wider ${trend.isUp ? 'bg-status-success/10 text-status-success border-status-success/20' : 'bg-status-danger/10 text-status-danger border-status-danger/20'}`}>
                  {trend.isUp ? '↑' : '↓'} {trend.value}
                </span>
              )}
            </div>
            {description && (
              <Text size="xs" variant="muted" className="mt-2 block font-medium">
                {description}
              </Text>
            )}
          </div>
          <div className={`p-4 rounded-2xl transition-all duration-300 shadow-inner border border-border/10 ${iconBgStyles[variant]}`}>
            <Icon className={`w-7 h-7 transition-transform group-hover:scale-110 ${variant === 'neutral' ? 'text-neutral-400' : ''}`} />
          </div>
        </Flex>
      </CardContent>
    </Card>
  );
};
