import { BadgeVariant } from "@/components/ui/Badge/Badge";

// Shared by the articles table and the article view page so both show the same badge and date.

// Values are Article_Type__c from the migrated metadata ("Application Notes" is excluded by the backend).
export const getArticleTypeVariant = (type: string): BadgeVariant => {
  switch (type) {
    case "How To": return "success-light";
    case "Example/Script": return "info-light";
    case "Training": return "amber-light";
    case "Known Issues & Troubleshooting": return "danger-light";
    default: return "violet-light";
  }
};

export const formatPublishedDate = (iso?: string | null): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
};

// Values are document_type from /api/documents ("PDF" or "HTML" for migrated documents).
export const getDocumentTypeVariant = (type: string): BadgeVariant => {
  switch (type.toUpperCase()) {
    case "PDF": return "amber-light";
    case "HTML": return "info-light";
    default: return "neutral";
  }
};
