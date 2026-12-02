import React from "react";
import { Avatar } from "@/components/ui/Avatar/Avatar";
import { Title, Text } from "@/components/ui/Typography/Typography";
import { Flex } from "@/components/ui/Flex/Flex";

export function ArticleMeta({ article }: { article: any }) {
  return (
    <>
      <Avatar
        size="xl"
        initials="KM"
        backgroundColor="#b8860b"
        className="absolute -top-12 left-10 w-[72px] h-[72px] border-4 border-border shadow-sm text-[28px]"
      />

      <Title level={1} className="text-[32px] font-bold text-neutral-900 mt-2 mb-4 leading-tight">
        {article.title}
      </Title>

      <Flex align="center" gap="xs" wrap="wrap" className="mb-10 pb-2">
        <Flex align="center" gap="xs" className="shrink-0">
          <Avatar size="xs" initials="KM" backgroundColor="#b8860b" className="w-5 h-5 text-[10px]" />
          <Text size="sm" weight="semibold" color="neutral-500">Created by: {article.author}</Text>
        </Flex>

        <Text color="neutral-300" className="mx-1">|</Text>
        <Text size="sm" weight="semibold" color="neutral-500">Last Updated: {article.createdAt}</Text>

        <Text color="neutral-300" className="mx-1">•</Text>
        <Text size="sm" weight="semibold" color="neutral-500">{article.readTime}</Text>

        <Text color="neutral-300" className="mx-1">•</Text>
        <Flex align="center" gap="xs" className="shrink-0">
          <svg className="w-4 h-4 text-neutral-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
          </svg>
          <Text size="sm" weight="semibold" color="neutral-500">{article.views} people viewed</Text>
        </Flex>

        <Text color="neutral-300" className="mx-1">•</Text>
        <Text size="sm" weight="semibold" color="primary" className="cursor-pointer hover:underline">Show more</Text>
      </Flex>
    </>
  );
}
