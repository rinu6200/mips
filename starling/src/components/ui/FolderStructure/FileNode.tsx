import { normalize, normalizePathname } from "@/components/download-hub/Utils";
import { FileText } from "lucide-react";
import { usePathname } from "next/dist/client/components/navigation";
import Link from "next/link";

const FileNode = ({
  href,
  id,
  label,
  level = 0,
  effectiveActiveKey,
}: {
  id: string;
  href: string;
  label: string;
  level?: number;
  effectiveActiveKey: string;
}) => {
  const pathname = usePathname();
  const pathNorm = normalizePathname(pathname || "");

  const hrefNorm = normalizePathname(href);
  const isActive =
    (effectiveActiveKey ? normalize(id) === effectiveActiveKey : false) ||
    pathNorm === hrefNorm;

  return (
    <Link href={href} className="block w-full">
      <div
        className={`flex items-center gap-2 px-3 py-1.5 text-sm font-semibold cursor-pointer group truncate transition-all
            ${isActive
            ? "text-brand-primary bg-brand-primary/10 rounded-lg border-l-2 border-brand-primary"
            : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 rounded-lg"
          }`}
        style={{ paddingLeft: `${level * 16 + 12}px` }}
        title={label}
      >
        <FileText
          className={`w-4 h-4 shrink-0 ${isActive
            ? "text-brand-primary"
            : "text-neutral-400 dark:text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-300"
            }`}
        />
        <span
          className={`truncate text-sm font-semibold ${isActive ? "text-brand-primary" : "text-neutral-700 dark:text-neutral-700"
            }`}
        >
          {label}
        </span>
      </div>
    </Link>
  );
};

export default FileNode;
