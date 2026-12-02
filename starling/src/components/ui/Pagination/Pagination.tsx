import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../Button/Button";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onChange: (page: number) => void;
  className?: string;
  hasMore?: boolean;
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  onChange,
  className = "",
  hasMore = false,
}) => {
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1);

  // Show a max of 5 pages around current page
  const visiblePages = pages.filter(p =>
    p === 1 || p === totalPages || (p >= currentPage - 2 && p <= currentPage + 2)
  );

  return (
    <div className={cx("flex items-center gap-2", className)}>
      <Button
        variant="default"
        size="sm"
        icon={ChevronLeft}
        disabled={currentPage === 1}
        onClick={() => onChange(currentPage - 1)}
        className="w-10 h-10 p-0"
      />

      <div className="flex items-center gap-1">
        {visiblePages.map((page, index) => {
          const prevPage = visiblePages[index - 1];
          const hasGap = prevPage && page - prevPage > 1;

          return (
            <React.Fragment key={page}>
              {hasGap && <span className="px-2 text-neutral-400">...</span>}
              <Button
                variant={currentPage === page ? "primary" : "default"}
                size="sm"
                onClick={() => onChange(page)}
                className="w-10 h-10 p-0"
              >
                {page}
              </Button>
            </React.Fragment>
          );
        })}
      </div>

      <Button
        variant="default"
        size="sm"
        icon={ChevronRight}
        disabled={currentPage === totalPages && !hasMore}
        onClick={() => onChange(currentPage + 1)}
        className="w-10 h-10 p-0"
      />
    </div>
  );
};
