import React from "react";
import { Badge } from "../Badge/Badge";
import { Card, CardContent } from "../Card/Card";
import { Title, Text } from "../Typography/Typography";
import { Button } from "../Button/Button";
import { Flex } from "../Flex/Flex";
import { ExternalLink } from "lucide-react";

interface ResourceCardProps {
  title: string;
  type: string;
  match?: string;
  id: string;
  relevance: string;
  lastUpdated?: string;
  views?: string;
  resolvedOn?: string;
  keywords?: string[];
  onView?: () => void;
  onUnlink?: () => void;
  className?: string;
}

export const ResourceCard: React.FC<ResourceCardProps> = ({
  title,
  type,
  match,
  id,
  relevance,
  lastUpdated,
  views,
  resolvedOn,
  keywords,
  onView,
  onUnlink,
}) => {
  return (
    <Card shadow="md">
      <CardContent>
        <Flex justify="between" align="start" className="mb-6">
          <Flex gap="sm" align="center">
            <Title level={3} color="neutral-900" className="text-xl group-hover:text-brand-primary transition-colors uppercase tracking-tight">
              {title}
            </Title>
            <Badge variant="neutral" size="sm" uppercase>
              {type}
            </Badge>
            {match && (
              <Badge variant="primary" size="sm" uppercase>
                {match}
              </Badge>
            )}
          </Flex>
          <Flex gap="xs">
            <Button
              variant="ghost"
              size="xs"
              uppercase
              icon={ExternalLink}
              iconPosition="right"
              onClick={onView}
              className="text-brand-primary font-black h-auto tracking-widest"
            >
              View {type}
            </Button>
            {type === 'Ticket' && (
              <Button variant="outline" size="xs" uppercase onClick={onUnlink} className="font-black tracking-widest">
                Unlink
              </Button>
            )}
          </Flex>
        </Flex>

        <Flex gap="sm" className="mb-8 border-b border-border pb-4">
          <Text size="xs" uppercase weight="black" color="neutral-400" className="tracking-widest">
            {type === 'Article' ? `Article #: ${id}` : `ID: ${id}`}
          </Text>
          <div className="w-1 h-1 rounded-full bg-neutral-200 self-center" />
          <Text size="xs" uppercase weight="black" color="neutral-400" className="tracking-widest">
            {type === 'Article' ? `Updated: ${lastUpdated}` : `Resolved: ${resolvedOn}`}
          </Text>
          {type === 'Article' && (
            <>
              <div className="w-1 h-1 rounded-full bg-neutral-200 self-center" />
              <Text size="xs" uppercase weight="black" color="neutral-400" className="tracking-widest">Views: {views}</Text>
            </>
          )}
          {type === 'Ticket' && keywords && keywords.length > 0 && (
            <>
              <div className="w-1 h-1 rounded-full bg-neutral-200 self-center" />
              <Text size="xs" uppercase weight="black" color="neutral-400" className="tracking-widest truncate max-w-xs">
                Keywords: {keywords.join(', ')}
              </Text>
            </>
          )}
        </Flex>

        <div className="bg-neutral-50/50 rounded-2xl p-6 border border-border/50 shadow-inner">
          <Text size="xs" uppercase weight="black" color="primary" className="tracking-widest block mb-2">Relevance Score</Text>
          <Text size="sm" color="neutral-600" weight="medium" className="leading-relaxed italic">{relevance}</Text>
        </div>
      </CardContent>
    </Card>
  );
};
