"use client";

import { normalize } from "@/components/download-hub/Utils";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import FileNode from "./FileNode";
import FolderNode from "./FolderNode";

type GenericNode = {
  [key: string]: any;
};

const RenderFolders = ({
  data,
  keys,
  level = 0,
  slugOverride,
  siteId,
  expanded,
  setExpanded,
}: {
  data: GenericNode[];
  level?: number;
  keys: { fieldName: string; level: number }[];
  slugOverride?: string[];
  siteId?: string;
  expanded?: Record<string, boolean>;
  setExpanded?: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}) => {
  // Drive active/expanded state from server-provided slug to avoid hydration mismatch
  const paramsSlug = slugOverride;

  const [localSlug, setLocalSlug] = useState<string[]>(paramsSlug ?? []);
  const [internalExpanded, setInternalExpanded] = useState<Record<string, boolean>>({});
  const activeExpanded = expanded ?? internalExpanded;
  const activeSetExpanded = setExpanded ?? setInternalExpanded;
  const [tailKey, setTailKey] = useState<string | undefined>(undefined);
  const router = useRouter();
  const pathname = usePathname();

  // Sync localSlug from server-provided slug, else from current pathname (keeps root clearing correct)
  useEffect(() => {
    if (Array.isArray(paramsSlug) && paramsSlug.length > 0) {
      setLocalSlug(paramsSlug.map((s) => decodeURIComponent(s)));
      return;
    }
    const base = "/download-hub";
    const path = pathname || "";
    if (path.startsWith(base)) {
      const parts = path
        .slice(base.length)
        .split("/")
        .filter(Boolean)
        .map((p) => decodeURIComponent(p));
      setLocalSlug(parts); // even when [], ensures root clears highlight
    } else {
      setLocalSlug([]);
    }
  }, [paramsSlug, pathname]);

  // Active node is the last slug segment; only it should be highlighted.
  const activeKey =
    localSlug && localSlug.length
      ? normalize(localSlug[localSlug.length - 1])
      : undefined;

  // Fallback: keep last path segment in sync with current route
  useEffect(() => {
    const parts = (pathname || "").split("/").filter(Boolean);
    const last = parts.length
      ? decodeURIComponent(parts[parts.length - 1])
      : undefined;
    setTailKey(last ? normalize(last) : undefined);
  }, [pathname]);
  const toggleExpand = (e: React.MouseEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    const k = normalize(key);
    activeSetExpanded((prev) => {
      return {
        ...prev,
        [k]: k in prev ? !prev[k] : true,
      };
    });
  };
  const effectiveActiveKey = activeKey ?? tailKey;

  const getHref = (href: string) =>
    siteId ? `${href}?siteId=${encodeURIComponent(siteId)}` : href;

  const getParams = (slug: string[]) => {
    const obj: Record<string, boolean> = {};
    if (slug && slug.length) {
      slug.forEach((item) => {
        const decoded = decodeURIComponent(item);
        const normalized = normalize(decoded);
        obj[normalized] = activeExpanded && normalized in activeExpanded ? activeExpanded[normalized] : true;
      });
    }
    return obj;
  };
  // Keep expanded state aligned with slug changes
  useEffect(() => {
    activeSetExpanded((prev) => {
      return { ...prev, ...getParams(localSlug) };
    });
  }, [localSlug]);

  if (!Array.isArray(data)) return null;

  const renderNodes = (
    items: GenericNode[],
    level: number,
    href: string,
  ): React.ReactNode => {
    if (!Array.isArray(items)) return null;
    if (level !== 0 && level === keys.length - 1) {
      return items?.map((item, index) => (
        <FileNode
          effectiveActiveKey={effectiveActiveKey ?? ""}
          id={`${item.productId}`}
          href={getHref(`${href}/${encodeURIComponent(item.productId)}`)}
          key={`${item.productId}-${level}-${index}`}
          label={`${item.name}`}
          level={level}
          data-level={level}
        ></FileNode>
      ));
    }
    const nextChildrenKey = keys[level + 1]?.fieldName;
    return items.map((item, index) => {
      return (
        <FolderNode
          href={getHref(`${href}/${encodeURIComponent(item.name)}`)}
          id={`${item.name}`}
          key={`${item.name}-${level}-${index}`}
          label={`${item.name}`}
          level={level}
          data-level={level}
          isExpanded={
            activeExpanded && normalize(item.name) in activeExpanded
              ? activeExpanded[normalize(item.name)]
              : false
          }
          effectiveActiveKey={effectiveActiveKey ?? ""}
          router={router}
          toggleExpand={toggleExpand}
        >
          {nextChildrenKey &&
            Array.isArray(item[nextChildrenKey]) &&
            renderNodes(
              item[nextChildrenKey],
              level + 1,
              href + "/" + encodeURIComponent(item.name),
            )}
        </FolderNode>
      );
    });
  };

  return renderNodes(data, 0, "/download-hub");
};

export default RenderFolders;
