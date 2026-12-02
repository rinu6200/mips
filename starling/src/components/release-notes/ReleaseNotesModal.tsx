"use client";

import React from "react";
import { Modal, Badge, Skeleton, Alert } from "@/components/ui";
import { useReleaseNotes } from "@/data/releaseNotes/useReleaseNotes";
import { ReleaseNoteType } from "@/types/releaseNotes";

interface ReleaseNotesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const typeBadgeVariant: Record<ReleaseNoteType, "warning-light" | "info-light"> = {
  bugfix: "warning-light",
  enhancement: "info-light",
};

const typeLabel: Record<ReleaseNoteType, string> = {
  bugfix: "Bug Fix",
  enhancement: "Enhancement",
};

function formatDate(dateString: string) {
  return new Date(dateString).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

const SKELETON_ROWS = 4;

function ReleaseNoteSkeletonRow({ isLast }: { isLast: boolean }) {
  return (
    <div className={isLast ? "" : "pb-4 mb-4 border-b border-border"}>
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <Skeleton width={72} height={11} />
        <Skeleton width={64} height={20} />
      </div>
      <Skeleton height={13} className="mb-1.5" />
      <Skeleton width="65%" height={13} />
    </div>
  );
}

export const ReleaseNotesModal: React.FC<ReleaseNotesModalProps> = ({ isOpen, onClose }) => {
  const { data, isLoading, isError } = useReleaseNotes(isOpen);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="What's New" maxWidth="max-w-lg">
      <div className="p-6">
        {isLoading &&
          Array.from({ length: SKELETON_ROWS }).map((_, index) => (
            <ReleaseNoteSkeletonRow key={index} isLast={index === SKELETON_ROWS - 1} />
          ))}

        {!isLoading && isError && (
          <Alert
            variant="danger"
            title="Unable to load release notes"
            description="Please try again later."
          />
        )}

        {!isLoading && !isError && data && data.length === 0 && (
          <p className="text-sm text-neutral-500 text-center py-6">
            No release notes to show.
          </p>
        )}

        {!isLoading && !isError && data && data.length > 0 && (
          <ul>
            {data.map((entry, index) => (
              <li
                key={entry.id}
                className={
                  index < data.length - 1
                    ? "pb-4 mb-4 border-b border-border"
                    : ""
                }
              >
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <span className="text-xs font-medium text-neutral-500">
                    {formatDate(entry.date)}
                  </span>
                  <Badge variant={typeBadgeVariant[entry.type]} size="sm">
                    {typeLabel[entry.type]}
                  </Badge>
                </div>
                <p className="text-sm text-neutral-800 dark:text-neutral-700 leading-relaxed">
                  {entry.text}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
};
