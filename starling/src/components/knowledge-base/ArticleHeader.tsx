import { Share, MoreHorizontal, Eye, Link as LinkIcon } from "lucide-react";
import React from "react";
import { Flex } from "@/components/ui/Flex/Flex";
import { Breadcrumb, BreadcrumbItem } from "@/components/ui/Breadcrumb/Breadcrumb";
import { Button } from "@/components/ui/Button/Button";

export function ArticleHeader({ breadcrumbs }: { breadcrumbs: string[] }) {
  return (
    <Flex align="center" justify="between" className="mb-4 w-full" wrap="wrap" gap="md">
      <Breadcrumb className="mb-0">
        {breadcrumbs.map((crumb, idx) => (
          <BreadcrumbItem key={crumb} active={idx === breadcrumbs.length - 1}>
            {crumb}
          </BreadcrumbItem>
        ))}
      </Breadcrumb>

      <Flex align="center" gap="sm">
        <Button
          variant="outline"
          size="sm"
          icon={Eye}
          className="font-bold border-border text-neutral-700 bg-card"
        />
        <Button
          variant="outline"
          size="sm"
          icon={Share}
          className="font-bold border-border text-neutral-700 bg-card"
        >
          Share
          <LinkIcon className="w-3.5 h-3.5 ml-1" />
        </Button>
        <Button variant="ghost" size="sm" className="p-1 px-1.5 text-neutral-400 hover:bg-neutral-100">
          <MoreHorizontal className="w-4 h-4" />
        </Button>
      </Flex>
    </Flex>
  );
}
