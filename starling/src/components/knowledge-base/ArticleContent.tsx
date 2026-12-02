/* eslint-disable @next/next/no-img-element */
import React from "react";
import { ThumbsUp, RotateCw } from "lucide-react";
import { ArticleSection } from "./ArticleSection";
import { Flex } from "@/components/ui/Flex/Flex";
import { Space } from "@/components/ui/Space/Space";
import { Button } from "@/components/ui/Button/Button";
import { Text } from "@/components/ui/Typography/Typography";
import { Avatar } from "@/components/ui/Avatar/Avatar";

export function ArticleContent({ sections }: { sections: any[] }) {
  return (
    <div className="w-full">
      <Space direction="vertical" size="md" className="w-full">
        {sections.map((section, idx) => (
          <ArticleSection key={idx} section={section} />
        ))}
      </Space>

      <div className="mt-12 pt-6 border-t border-border">
        <Flex align="center" justify="between" className="mb-8">
          <Flex align="center" gap="md">
            <Button
              variant="action"
              size="sm"
              icon={ThumbsUp}
              className="font-bold"
            >
              Like
            </Button>
            <Text size="sm" weight="semibold" color="neutral-500">Be the first to like this</Text>
          </Flex>

          <Flex align="center" gap="sm">
            <Text size="sm" weight="semibold" className="text-neutral-900 cursor-pointer hover:underline">No labels</Text>
            <RotateCw className="w-3.5 h-3.5 ml-1 cursor-pointer text-neutral-500 hover:text-neutral-700 transition-colors" />
          </Flex>
        </Flex>

        <Flex align="start" gap="md" className="w-full max-w-4xl">
          <Avatar
            src="https://i.pravatar.cc/150?u=kurt2"
            size="sm"
            className="border border-border"
          />
          <div className="flex-1">
            <div className="relative border border-border rounded-lg overflow-hidden bg-card hover:border-border transition-colors focus-within:border-pink-500 focus-within:ring-1 focus-within:ring-pink-500">
              <textarea
                placeholder="Write a comment..."
                className="w-full p-3 text-[13px] font-medium text-neutral-700 outline-none resize-y min-h-[60px] bg-transparent"
              />
              <div className="absolute bottom-2 right-2 cursor-pointer w-[14px] h-[14px] text-neutral-400 -rotate-45">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 2L11 13" />
                  <path d="M22 2L15 22L11 13L2 9Z" />
                </svg>
              </div>
            </div>
          </div>
        </Flex>
      </div>
    </div>
  );
}
