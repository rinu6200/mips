/* eslint-disable @next/next/no-img-element */
"use client";

import { useRouter } from "next/navigation";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { TitleMain } from "@/components/layout/PageHeader";
import { Title } from "@/components/ui";
import { BookOpen, ChevronRight, Video } from "lucide-react";
import { MipsLogo } from "@/components/MipsLogo";

const HERO_IMAGE_URL = "/images/kb-documents-hero.png";

// STARLINGEX-752: Articles and Documents temporarily hidden, content not ready to go live.
const KB_CATEGORIES: Array<{
  id: number;
  title: string;
  description: string;
  icon: typeof BookOpen;
  href: string;
}> = [
  // {
  //   id: 1,
  //   title: "Articles",
  //   description: "Browse technical guides, how-tos, and reference documentation.",
  //   icon: BookOpen,
  //   href: "/knowledge-base/articles",
  // },
  // {
  //   id: 2,
  //   title: "Documents",
  //   description: "Access datasheets, specifications, and official product documents.",
  //   icon: FileText,
  //   href: "/knowledge-base/documents",
  // },
  {
    id: 3,
    title: "Training Videos",
    description: "Watch product demos, training sessions, and technical tutorials.",
    icon: Video,
    href: "/knowledge-base/training-videos",
  },
];

export default function KnowledgeBasePage({
  canViewTrainingVideos = false,
}: {
  canViewTrainingVideos?: boolean;
}) {
  const router = useRouter();
  const visibleCategories = canViewTrainingVideos
    ? KB_CATEGORIES
    : KB_CATEGORIES.filter((item) => item.href !== "/knowledge-base/training-videos");

  return (
    <DashboardLayout mainClassName="">
      <div className="w-full px-4 md:px-8 py-8">
        <div className="w-full flex flex-col pb-20 overflow-hidden">
          <div className="bg-card rounded-2xl shadow-sm border border-border overflow-hidden min-h-[500px]">

            {/* Hero */}
            <div className="relative w-full h-[200px] bg-gray-900 rounded-t-2xl overflow-hidden">
              <img src={HERO_IMAGE_URL} alt="Hero" className="w-full h-full object-cover opacity-70" style={{ objectPosition: "center 54%" }} />
            </div>

            <div className="px-10 pb-10 pt-10 relative bg-card rounded-b-2xl">

              {/* Logo avatar overlap */}
              <div className="absolute -top-12 left-10 w-[72px] h-[72px] rounded-full border-4 border-card bg-card shadow-sm flex items-center justify-center">
                <MipsLogo width="40" height="40" />
              </div>

              <div className="mb-6">
                <TitleMain>
                  <Title level={1}>Knowledge Base</Title>
                </TitleMain>
              </div>

              {/* Category cards */}
              <div className="mb-12">
                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 ${
                    visibleCategories.length >= 3 ? "lg:grid-cols-3" : "lg:grid-cols-2"
                  } gap-8 w-full max-w-6xl mx-auto`}
                >
                  {visibleCategories.map((item) => (
                    <button
                      key={item.title}
                      onClick={() => router.push(item.href)}
                      className="flex flex-col items-center text-center p-8 bg-card border border-border rounded-2xl hover:border-brand-primary/40 transition-all group shadow-[0px_10px_60px_0px_#262D7614] dark:shadow-none"
                    >
                      <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4 group-hover:bg-brand-primary/10 transition-colors">
                        <item.icon className="w-9 h-9 text-brand-primary" />
                      </div>
                      <h3 className="text-[20px] font-bold text-foreground mb-1.5">{item.title}</h3>
                      <p className="text-[13px] text-muted-foreground font-medium leading-relaxed">{item.description}</p>
                      <div className="mt-4 flex items-center gap-1 text-[13px] font-bold text-brand-primary group-hover:gap-2 transition-all">
                        Browse {item.title} <ChevronRight className="w-4 h-4" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>

            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
