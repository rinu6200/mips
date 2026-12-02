import { normalize, normalizePathname } from "@/components/download-hub/Utils";
import { ChevronDown, ChevronRight, Folder, FolderOpen } from "lucide-react";
import { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { usePathname } from "next/navigation";
import React from "react";

const FolderNode = ({
  id,
  label,
  children,
  level = 0,
  href,
  isExpanded,
  toggleExpand,
  router,
  effectiveActiveKey,
}: {
  id: string;
  label: string;
  children?: React.ReactNode;
  level?: number;
  href: string;
  isExpanded: boolean;
  router: AppRouterInstance;
  toggleExpand: (e: React.MouseEvent, id: string) => void;
  effectiveActiveKey: string;
}) => {
  const pathname = usePathname();
  const pathNorm = normalizePathname(pathname || "");
  const hrefNorm = normalizePathname(href);
  const isActive =
    (effectiveActiveKey ? normalize(id) === effectiveActiveKey : false) ||
    pathNorm === hrefNorm;

  return (
    <div>
      <div
        className={`flex items-center gap-2 px-3 py-1.5 text-sm font-semibold cursor-pointer group truncate transition-all ${isActive
          ? "text-brand-primary rounded-lg"
          : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 rounded-lg"
          }`}
        style={{ paddingLeft: `${level * 16 + 12}px` }}
        onClick={(e) => {
          router.push(href);
          toggleExpand(e, id);
        }}
      >
        {isExpanded ? (
          <ChevronDown
            className={`w-4 h-4 shrink-0 ${isActive
              ? "text-brand-primary"
              : "text-neutral-400 dark:text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-300"
              }`}
          />
        ) : (
          <ChevronRight
            className={`w-4 h-4 shrink-0 ${isActive
              ? "text-brand-primary"
              : "text-neutral-400 dark:text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-300"
              }`}
          />
        )}
        {isExpanded ? (
          <FolderOpen
            className={`w-4 h-4 shrink-0 ${isActive
              ? "text-brand-primary"
              : "text-neutral-400 dark:text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-300"
              }`}
          />
        ) : (
          <Folder
            className={`w-4 h-4 shrink-0 ${isActive
              ? "text-brand-primary"
              : "text-neutral-400 dark:text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-300"
              }`}
          />
        )}
        <span
          className={`truncate text-sm font-semibold ${isActive ? "text-brand-primary" : "text-neutral-700 dark:text-neutral-800"
            }`}
        >
          {label}
        </span>
      </div>
      {isExpanded && children && (
        <div className="mt-0.5 space-y-0.5 text-neutral-600 dark:text-neutral-500">{children}</div>
      )}
    </div>
  );
};

export default FolderNode;
