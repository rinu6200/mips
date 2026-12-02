import React from "react";
import { Search, ChevronDown, SlidersHorizontal, LucideIcon } from "lucide-react";
import { Input, Button, Flex } from "@/components/ui";

export interface FilterOption {
  label: string;
  key: string;
  icon?: LucideIcon;
}

interface FilterBarProps {
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  filters?: FilterOption[];
  onFilterClick?: (key: string) => void;
  showExtendedFilters?: boolean;
  onExtendedFiltersClick?: () => void;
  className?: string;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  searchPlaceholder = "Search...",
  searchValue = "",
  onSearchChange,
  filters = [],
  onFilterClick,
  showExtendedFilters = false,
  onExtendedFiltersClick,
  className = "",
}) => {
  return (
    <Flex wrap="wrap" gap="lg" className={`mb-6 ${className}`}>
      <div className="relative max-w-sm flex-1 min-w-[200px]">
        <Input
          icon={Search}
          placeholder={searchPlaceholder}
          value={searchValue}
          onChange={(e) => onSearchChange?.(e.target.value)}
          className="w-full"
        />
      </div>

      {filters.map((filter) => (
        <Button
          key={filter.key}
          variant="outline"
          size="md"
          icon={filter.icon || ChevronDown}
          iconPosition="right"
          onClick={() => onFilterClick?.(filter.key)}
          className="bg-card"
        >
          {filter.label}
        </Button>
      ))}

      {showExtendedFilters && (
        <Button
          variant="outline"
          size="md"
          icon={SlidersHorizontal}
          onClick={onExtendedFiltersClick}
          className="bg-card"
        />
      )}
    </Flex>
  );
};
