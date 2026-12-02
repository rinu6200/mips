/* eslint-disable react/no-unescaped-entities, @next/next/no-img-element */
"use client";

import React from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { KnowledgeBaseSidebar } from "@/modules/knowledge-base/components/KnowledgeBaseSidebar";
import { ArticleHeader } from "./ArticleHeader";
import { ArticleMeta } from "./ArticleMeta";
import { ArticleContent } from "./ArticleContent";
import { Flex } from "@/components/ui/Flex/Flex";
import { Card, CardContent } from "@/components/ui/Card/Card";

export type Section = {
  title: string;
  icon: string;
  content: React.ReactNode;
};

export type Article = {
  id: string;
  title: string;
  category: string;
  subcategory: string;
  content: Section[];
  author: string;
  createdAt: string;
  readTime: string;
  views: number;
};

const mockArticle: Article = {
  id: "dev-kit-overview",
  title: "What's in the Box: P8700 Series Development Kit Overview",
  category: "ip-processors",
  subcategory: "p8700-series",
  author: "Kurt Martin",
  createdAt: "May 25, 2025",
  readTime: "3min read",
  views: 45,
  content: [
    {
      title: "What's Included in the Kit",
      icon: "📦",
      content: (
        <>
          <p className="mb-4 text-[13px] text-neutral-700">The P8700 Series represents a leap forward in high-performance, low-power chip design — and for developers, researchers, and system architects alike, the P8700 Development Kit is the gateway to fully leveraging its potential. In this overview, we break down what's included in the kit, how it's structured, and how to get started on day one.</p>
          <p className="mb-4 text-[13px] text-neutral-700">The P8700 Series Development Kit ships with everything needed to prototype, benchmark, and validate workloads on the chip:</p>
          <ul className="list-disc pl-5 mt-2 space-y-2 marker:text-neutral-400 text-[13px] text-neutral-700">
            <li><strong>P8700 Evaluation Board:</strong> Featuring the full P8700 silicon implementation with support for onboard debugging, GPIO access, JTAG, and expansion headers for peripherals.</li>
            <li><strong>Pre-Loaded SDK Toolkit (v3.0):</strong> Bundled on USB, this toolkit includes compilers, debuggers, profilers, and the P8700 API interface layer optimized for bare-metal and embedded OS environments.</li>
            <li>
              <strong>Reference Designs:</strong> The kit contains 8 ready-to-run reference projects, including:
              <ul className="list-[circle] pl-5 mt-2 space-y-1">
                <li>AI Edge Inference Engine</li>
                <li>Memory Bandwidth Diagnostic</li>
                <li>Cryptographic Accelerator Pipeline</li>
                <li>Custom Bootloader Template</li>
              </ul>
            </li>
            <li><strong>Documentation Bundle:</strong> Digital access to full datasheets, getting started guides, and low-level register maps. Also includes board schematics and layout files.</li>
            <li><strong>Cables & Power Supply:</strong> USB-C power adapter, USB-to-JTAG debug cable, and high-speed serial connector for interfacing with external components.</li>
          </ul>
        </>
      ),
    },
    {
      title: "Tools & Software Ecosystem",
      icon: "🧰",
      content: (
        <>
          <p className="mb-4 text-[13px] text-neutral-700">The included SDK Toolkit is tightly integrated with the Codescape IDE and supports:</p>
          <ul className="list-disc pl-5 mt-2 space-y-2 mb-4 marker:text-neutral-400 text-[13px] text-neutral-700">
            <li>C/C++ cross-compilation targeting P8700</li>
            <li>On-chip profiling and power analysis</li>
            <li>Peripheral abstraction layer libraries</li>
            <li>Python-based scripting for automation</li>
          </ul>
          <p className="text-[13px] text-neutral-700">The development environment is Linux, macOS, and Windows compatible, with Docker container support for reproducibility.</p>
        </>
      ),
    },
    {
      title: "Getting Started in Under 30 Minutes",
      icon: "🚀",
      content: (
        <>
          <p className="mb-4 text-[13px] text-neutral-700">Setup is designed to be fast and frictionless. Users can:</p>
          <ol className="list-decimal pl-5 mt-2 space-y-2 mb-4 marker:text-neutral-400 font-semibold marker:font-bold text-[13px] text-neutral-700">
            <li><span className="font-medium">Power the board and connect via USB.</span></li>
            <li><span className="font-medium">Launch the preconfigured IDE workspace.</span></li>
            <li><span className="font-medium">Flash and run the "Hello Chip" diagnostic to verify setup.</span></li>
            <li><span className="font-medium">Explore the reference designs or import existing code.</span></li>
          </ol>
          <p className="text-[13px] text-neutral-700">For student labs or multi-user environments, provisioning scripts are included to standardize installs.</p>
        </>
      ),
    },
    {
      title: "Ideal Use Cases",
      icon: "🔍",
      content: (
        <>
          <p className="mb-4 text-[13px] text-neutral-700">The P8700 Kit is built for:</p>
          <ul className="list-disc pl-5 space-y-2 marker:text-neutral-400 text-[13px] text-neutral-700">
            <li>University research labs validating chip-based AI workloads</li>
            <li>Embedded systems prototyping in IoT and robotics</li>
            <li>Teaching high-performance compute design in academic courses</li>
            <li>Benchmarking in system-level security or energy-aware computing</li>
          </ul>
        </>
      ),
    },
    {
      title: "Final Thoughts",
      icon: "📝",
      content: (
        <p className="text-[13px] text-neutral-700">Whether you're exploring parallel workloads, testing secure boot processes, or teaching chip-level development, the P8700 Series Development Kit provides a rich, accessible entry point. With its mix of powerful tools, reference content, and full-stack support, it's not just a dev board — it's a full ecosystem.</p>
      ),
    }
  ],
};

const HERO_IMAGE_URL = "https://images.unsplash.com/photo-1620712943543-bcc4688e7485?q=80&w=1500&auto=format&fit=crop";

export function ArticlePage({ slug }: { slug: string[] }) {
  const article = mockArticle;

  return (
    <DashboardLayout mainClassName="">
      <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-8 flex flex-col lg:flex-row items-start gap-8">
        <div className="w-full lg:w-[280px] shrink-0">
          <KnowledgeBaseSidebar />
        </div>

        <div className="flex-1 w-full flex flex-col pb-20 overflow-hidden">
          <ArticleHeader breadcrumbs={["Products", "IP Processors", "P8700 Series", article.title]} />

          <div className="w-full">
            <Card shadow="sm" className="rounded-2xl border-border overflow-hidden min-h-[500px]">
              <div className="relative w-full h-[180px] bg-neutral-900 overflow-hidden">
                <img src={HERO_IMAGE_URL} alt="Hero" className="w-full h-full object-cover opacity-70 mix-blend-screen" />
                <div className="absolute inset-0 bg-blue-900/40 mix-blend-multiply" />
              </div>

              <CardContent noPadding className="px-10 pb-10 pt-10 relative bg-card">
                <ArticleMeta article={article} />
                <ArticleContent sections={article.content} />
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
