import React from "react";
import { LucideIcon } from "lucide-react";
import { Flex } from "../Flex/Flex";
import { Text } from "../Typography/Typography";
import { Badge } from "../Badge/Badge";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface InfoRowProps {
  label: string;
  icon?: LucideIcon;
  children: React.ReactNode;
  modified?: boolean;
  className?: string;
  labelClassName?: string;
  contentClassName?: string;
}

export const InfoRow: React.FC<InfoRowProps> = ({
  label,
  icon: Icon,
  children,
  modified = false,
  className = "",
  labelClassName = "",
  contentClassName = "",
}) => {
  return (
    <div className={cx("group", className)}>
      <Flex align="center" gap="sm" className="mb-2">
        {Icon && (
          <Icon className="w-4 h-4 text-neutral-400 group-hover:text-brand-primary transition-colors shrink-0" />
        )}
        <Text
          size="xs"
          variant="muted"
          className={cx("uppercase font-bold tracking-widest", labelClassName)}
        >
          {label}
        </Text>
        {modified && (
          <Badge
            variant="primary"
            size="sm"
            className="ml-1 scale-75 origin-left italic"
          >
            Modified
          </Badge>
        )}
      </Flex>
      <div className={cx("pl-1", Icon ? "pl-6" : "", contentClassName)}>
        {children}
      </div>
    </div>
  );
};
