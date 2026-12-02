"use client";

import React, { useState } from "react";
import { ChevronRight, ChevronDown, UserPlus, Search, FileText, User, Clock, Star, LayoutGrid, LayoutList, MoreHorizontal, Folder, FolderOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Flex } from "@/components/ui/Flex/Flex";
import { Text } from "@/components/ui/Typography/Typography";
import { Input } from "@/components/ui/Input/Input";
import { Button } from "@/components/ui/Button/Button";
import { Card } from "@/components/ui";

export function KnowledgeBaseSidebar() {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    mips_kb: true,
    ip_processors: true,
    p8700: true,
  });

  const toggleExpand = (e: React.MouseEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  /* istanbul ignore next */
  const FolderNode = ({ id, label, children, level = 0 }: { id: string, label: string, children?: React.ReactNode, level?: number }) => {
    const isExpanded = expanded[id];
    const isRoot = level === 0;

    return (
      <div>
        <div
          className={`flex items-center gap-2 px-3 py-2 text-sm font-semibold text-neutral-600 hover:bg-muted rounded-lg cursor-pointer group ${isRoot ? 'ml-1' : ''}`}
          style={!isRoot ? { marginLeft: `${level * 16 + 4}px` } : {}}
          onClick={(e) => toggleExpand(e, id)}
        >
          {isExpanded ? (
            <ChevronDown className="w-4 h-4 text-neutral-600 shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 shrink-0" />
          )}
          {isExpanded ? (
            <FolderOpen className="w-4 h-4 text-brand-primary shrink-0" />
          ) : (
            <Folder className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 shrink-0" />
          )}
          <Text size="sm" weight="semibold" className="truncate">{label}</Text>
        </div>
        {isExpanded && children && (
          <div className="mt-0.5 space-y-0.5 text-neutral-600">
            {children}
          </div>
        )}
      </div>
    );
  };

  /* istanbul ignore next */
  const FileNode = ({ href, label, level = 0 }: { href: string, label: string, level?: number }) => {
    const isActive = pathname === href;

    return (
      <Link href={href} className="block w-full">
        <div
          className={`flex items-center gap-2 px-3 py-2 text-sm font-semibold cursor-pointer group truncate 
            ${isActive
              ? "text-brand-primary bg-brand-primary/10 border-l-2 border-pink-500 rounded-r-lg"
              : "text-neutral-600 hover:bg-muted rounded-lg"
            }`}
          style={!isActive ? { marginLeft: `${level * 16 + 4}px` } : { paddingLeft: `${level * 16 + 12 - 2}px` }}
          title={label}
        >
          <FileText className={`w-4 h-4 shrink-0 ${isActive ? "text-brand-primary" : "text-neutral-400 group-hover:text-neutral-600"}`} />
          <Text size="sm" weight="semibold" className="truncate block w-full">{label}</Text>
        </div>
      </Link>
    );
  };

  const HomeNode = () => {
    const isActive = pathname === "/knowledge-base";
    return (
      <Link href="/knowledge-base" className="block w-full">
        <div
          className={`flex items-center gap-2 px-3 py-2 ml-1 text-sm font-semibold cursor-pointer group 
            ${isActive
              ? "text-brand-primary bg-brand-primary/10 border-l-2 border-pink-500 rounded-r-lg"
              : "text-neutral-600 hover:bg-muted rounded-lg"
            }`}
        >
          {isActive ? (
            <span className="w-4 h-4 flex items-center justify-center text-brand-primary">→</span>
          ) : (
            <Folder className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600 shrink-0" />
          )}
          <Text size="sm" weight="semibold" className="truncate block w-full">Get Started</Text>
        </div>
      </Link>
    );
  };

  return (
    <Card>
      <Flex direction="column" gap="xs" className="px-4 pb-4 pt-4 border-b border-border">
        <button className="flex items-center gap-3 w-full px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary rounded-lg transition-colors">
          <User className="w-4 h-4" />
          <Text size="sm" weight="semibold">For you</Text>
        </button>
        <button className="flex items-center justify-between w-full px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary rounded-lg transition-colors group">
          <Flex align="center" gap="sm">
            <Clock className="w-4 h-4" />
            <Text size="sm" weight="semibold">Recent</Text>
          </Flex>
          <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-brand-primary" />
        </button>
        <button className="flex items-center justify-between w-full px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary rounded-lg transition-colors group">
          <Flex align="center" gap="sm">
            <Star className="w-4 h-4" />
            <Text size="sm" weight="semibold">Starred</Text>
          </Flex>
          <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-brand-primary" />
        </button>
        <button className="flex items-center justify-between w-full px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary rounded-lg transition-colors group">
          <Flex align="center" gap="sm">
            <LayoutGrid className="w-4 h-4" />
            <Text size="sm" weight="semibold">Spaces</Text>
          </Flex>
          <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-brand-primary" />
        </button>
        <button className="flex items-center gap-3 w-full px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary rounded-lg transition-colors">
          <LayoutList className="w-4 h-4" />
          <Text size="sm" weight="semibold">Apps</Text>
        </button>
        <button className="flex items-center gap-3 w-full px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary rounded-lg transition-colors mt-2">
          <MoreHorizontal className="w-4 h-4" />
          <Text size="sm" weight="semibold">More</Text>
        </button>
      </Flex>

      <div className="px-4 py-6 flex-1 overflow-y-auto hidden-scrollbar">
        <Flex align="center" justify="between" className="mb-2">
          <Flex align="center" gap="sm" className="px-2">
            <div className="w-6 h-6 flex items-center justify-center">
              <svg width="24" height="24" viewBox="0 0 60 60" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M57.3791 13.4283H49.0508V2.41406L57.3791 13.4283Z" fill="#ff6012" />
                <path d="M46.4724 32.4268L31.4805 17.4126L46.4724 2.39844V32.4268Z" fill="black" />
                <path d="M21.2461 58.6061L31.4812 48.3558L21.2461 38.1055V58.6061Z" fill="black" />
                <path d="M4.36824 13.8886L2.40039 15.8594L33.1171 46.6217L35.085 44.6509L4.36824 13.8886Z" fill="#ff6012" />
                <path d="M7.72762 10.5214L5.75977 12.4922L36.4765 43.2545L38.4443 41.2837L7.72762 10.5214Z" fill="#ff6012" />
                <path d="M11.0889 7.15032L9.12109 9.12109L39.8378 39.8834L41.8057 37.9127L11.0889 7.15032Z" fill="#ff6012" />
                <path d="M14.4542 3.78313L12.4863 5.75391L43.2031 36.5162L45.1709 34.5455L14.4542 3.78313Z" fill="#ff6012" />
              </svg>
            </div>
            <Text size="sm" weight="bold" color="neutral-900">MIPS Knowledge Base</Text>
          </Flex>
          <button className="text-neutral-400 hover:text-neutral-900 transition-colors p-1">
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </Flex>

        <div className="space-y-1">
          <Flex align="center" gap="sm" className="px-3 py-2 text-sm font-semibold text-neutral-600 hover:bg-muted rounded-lg transition-colors cursor-pointer">
            <div className="w-4 h-4 flex items-center justify-center text-neutral-400">⚡</div>
            <Text size="sm" weight="semibold">Shortcuts</Text>
          </Flex>

          <Flex
            align="center"
            justify="between"
            className="px-3 py-2 text-sm font-semibold text-neutral-600 hover:bg-muted rounded-lg cursor-pointer transition-colors group"
            onClick={(e) => toggleExpand(e, "content")}
          >
            <Flex align="center" gap="sm">
              <FileText className="w-4 h-4 text-neutral-400 group-hover:text-neutral-600" />
              <Text size="sm" weight="semibold">Content</Text>
            </Flex>
            <span className="w-5 h-5 flex items-center justify-center rounded-sm hover:bg-neutral-200 text-neutral-400 text-lg leading-none transition-colors">+</span>
          </Flex>

          <div className="mt-2 mb-4 px-2">
            <Input
              placeholder="Search this space"
              icon={Search}
              className="text-xs font-semibold py-2"
            />
          </div>

          <div className="mt-2 space-y-0.5">
            <HomeNode />
            <FolderNode id="products" label="Products" level={0} />

            <FolderNode id="ip_processors" label="IP Processors" level={0}>
              <FolderNode id="p8700" label="P8700 Series" level={1}>
                <FileNode
                  href="/knowledge-base/ip-processors/p8700-series/architecture-deep-dive"
                  label="Inside the P8700 Series: Architecture Deep Dive"
                  level={2}
                />
                <FileNode
                  href="/knowledge-base/ip-processors/p8700-series/dev-kit-overview"
                  label="What's in the Box: P8700 Series Dev Kit Overview"
                  level={2}
                />
                <FileNode
                  href="/knowledge-base/ip-processors/p8700-series/migrating-legacy"
                  label="Migrating Legacy Projects to the P8700 Platform"
                  level={2}
                />
              </FolderNode>
              <FolderNode id="p8500" label="P8500 Series" level={1} />
            </FolderNode>

            <FolderNode id="software_tools" label="Software & Tools" level={0} />
            <FolderNode id="dev_tools" label="Developer Tools" level={0} />
            <FolderNode id="tutorials" label="Tutorials & Guides" level={0} />
            <FolderNode id="support" label="Support & Troubleshooting" level={0} />
            <FolderNode id="training" label="Training & Resources" level={0} />
            <FolderNode id="webinars" label="Webinars" level={0} />
            <FolderNode id="reference" label="Reference Materials" level={0} />
            <FolderNode id="code" label="Sample Code" level={0} />

            <Flex align="center" gap="sm" className="px-3 py-2 ml-1 mt-2 text-sm font-semibold text-neutral-600 hover:bg-muted rounded-lg cursor-pointer group">
              <Text weight="bold" color="neutral-400" className="w-4 h-4 flex items-center justify-center group-hover:text-neutral-600">+</Text>
              <Text size="sm" weight="semibold">Create</Text>
            </Flex>
          </div>
        </div>
      </div>

      <div className="px-4 mt-auto border-t border-border py-4">
        <Button
          variant="outline"
          fullWidth
          icon={UserPlus}
          className="font-bold text-sm"
        >
          Invite people
        </Button>
      </div>
      <style>{`
        .hidden-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .hidden-scrollbar {
          -ms-overflow-style: none;  /* IE and Edge */
          scrollbar-width: none;  /* Firefox */
        }
      `}</style>
    </Card>
  );
}
