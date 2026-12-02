import React from "react";
import { Flex } from "@/components/ui/Flex/Flex";
import { Title, Text } from "@/components/ui/Typography/Typography";

export function ArticleSection({ section }: { section: any }) {
  return (
    <div className="mb-10">
      <Flex align="center" gap="sm" className="mb-4 pb-2">
        <Text size="xl" className="leading-none">{section.icon}</Text>
        <Title level={2} className="text-[18px] font-bold text-neutral-800 m-0">
          {section.title}
        </Title>
      </Flex>
      <Text as="div" size="base" weight="medium" className="text-neutral-800 leading-relaxed max-w-4xl text-[15px]">
        {section.content}
      </Text>
    </div>
  );
}
