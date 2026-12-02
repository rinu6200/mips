// "use client";

// import React, { useState } from "react";
// import { DashboardLayout } from "@/components/layout/DashboardLayout";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { PageContent } from "@/components/layout/PageContent";
// import Link from "next/link";
// import { CatalogHardwareCard } from "./components/CatalogHardwareCard";
// import { Search, ChevronDown, Check, X, FileText, ChevronUp } from "lucide-react";

// export function CatalogProductDetailsPage({ productId }: { productId: string }) {
//     const displayId = productId.toUpperCase().replace("-", " ");

//     // Accordion state - expanded by default for the first item
//     const [expandedNotes, setExpandedNotes] = useState<string>("v1.2");

//     return (
//         <DashboardLayout>
//             <PageHeader sticky={true}>
//                 <div className="flex items-center justify-between">
//                     <div className="space-y-1">
//                         <div className="text-xs font-bold mb-1">
//                             <Link href="/products" className="text-brand-primary hover:opacity-90 hover:underline">
//                                 MIPS Product Catalog
//                             </Link>
//                             <span className="text-neutral-400 mx-2">/</span>
//                             <span className="text-brand-primary">Product Details</span>
//                         </div>
//                         <h1 className="text-2xl font-bold text-neutral-900">{displayId}</h1>
//                     </div>
//                     <button className="px-5 py-2 min-w-[140px] bg-brand-primary hover:opacity-90 text-white rounded font-bold transition-all shadow-sm active:scale-95 text-sm">
//                         Request Access
//                     </button>
//                 </div>
//             </PageHeader>

//             <PageContent className="px-4 xl:px-8 max-w-[1200px] mx-auto py-10">
//                 <div className="flex flex-col gap-6">

//                     {/* Main Hero Card - Removed background, border, shadow */}
//                     <div className="flex flex-col md:flex-row gap-10 mb-2">
//                         <CatalogHardwareCard
//                             line="SENSE"
//                             model={displayId}
//                             accentColor="bg-cyan-500"
//                             accentHex="#06b6d4"
//                         />
//                         <div className="flex-1 space-y-4 pt-2">
//                             <h2 className="text-2xl font-bold text-neutral-900">{displayId} Enhanced</h2>
//                             <p className="text-sm font-semibold text-neutral-800">
//                                 High-performance 32-bit RISC processor core for embedded applications
//                             </p>
//                             <p className="text-sm text-neutral-500 leading-relaxed font-medium">
//                                 The CPU M6500 is a versatile 32-bit RISC processor core designed for demanding embedded applications requiring exceptional performance and power efficiency. Built on proven MIPS architecture, it delivers up to 1.5 DMIPS/MHz with advanced features including dual-issue execution, configurable cache hierarchy, and integrated floating-point unit.
//                             </p>
//                         </div>
//                     </div>

//                     {/* Documentation Section */}
//                     <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col mt-4">
//                         <div className="px-8 py-5 border-b border-border flex justify-between items-center">
//                             <h3 className="text-base font-extrabold text-neutral-800">Documentation</h3>
//                             <button className="text-sm font-bold text-brand-primary hover:opacity-90 hover:underline">
//                                 View Product&apos;s Knowledge Base
//                             </button>
//                         </div>
//                         <div className="p-8 space-y-6">
//                             <div className="space-y-2">
//                                 <h4 className="text-sm font-bold text-neutral-800">Comprehensive documentation and resources for {displayId} development</h4>
//                                 <p className="text-sm text-neutral-500 leading-relaxed font-medium max-w-4xl">
//                                     Access complete technical documentation to accelerate your CPU M6500 integration and development process. Our comprehensive library includes detailed application notes with real-world implementation examples, step-by-step integration guides and user manuals, and software documentation covering APIs, drivers, and development tools.
//                                 </p>
//                             </div>

//                             <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-4">
//                                 {[
//                                     { title: "Arch documentation", pages: "600 pages" },
//                                     { title: "Programmers guide", pages: "400 pages" },
//                                     { title: "Integrators guide", pages: "150 pages" },
//                                     { title: "Physical design guide", pages: "70 pages" },
//                                     { title: "Data sheet", pages: "10 pages" },
//                                     { title: "Errata sheet", pages: "30 pages" }
//                                 ].map((doc, i) => (
//                                     <div key={i} className="flex gap-4 items-center">
//                                         <div className="w-12 h-12 bg-indigo-50 rounded flex items-center justify-center shrink-0">
//                                             <FileText className="w-6 h-6 text-indigo-300" />
//                                         </div>
//                                         <div className="flex flex-col">
//                                             <span className="text-sm font-bold text-brand-primary hover:underline cursor-pointer border-b border-brand-primary/20 pb-0.5 inline-block">{doc.title}</span>
//                                             <span className="text-xs font-semibold text-neutral-500 mt-1">{doc.pages}</span>
//                                         </div>
//                                     </div>
//                                 ))}
//                             </div>
//                         </div>
//                     </div>

//                     {/* Compatibility Section */}
//                     <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
//                         <div className="px-8 py-5 border-b border-border">
//                             <h3 className="text-base font-extrabold text-neutral-800">Compatibility</h3>
//                         </div>

//                         <div className="p-8">
//                             <div className="flex gap-4 mb-8">
//                                 <div className="relative w-full max-w-sm">
//                                     <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
//                                     <input
//                                         type="text"
//                                         placeholder="Search products"
//                                         className="w-full pl-10 pr-4 py-2 border border-border rounded focus:outline-none focus:ring-1 focus:ring-brand-primary text-sm bg-card font-medium"
//                                     />
//                                 </div>
//                                 <div className="relative">
//                                     <select className="appearance-none pl-4 pr-10 py-2 border border-border rounded focus:outline-none focus:ring-1 focus:ring-brand-primary text-sm bg-card cursor-pointer font-bold text-neutral-800 min-w-[140px]">
//                                         <option>IP Catalog</option>
//                                     </select>
//                                     <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500 pointer-events-none" />
//                                 </div>
//                             </div>

//                             <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
//                                 {/* Supported */}
//                                 <div className="space-y-4">
//                                     <h4 className="text-sm font-extrabold text-neutral-800 mb-6">Supported</h4>
//                                     {[
//                                         "CPU M6700",
//                                         "MIPS DebugConsole FPGA Core v1.2 Interface",
//                                         "SDK Toolkit v2.1",
//                                         "Android Security Module v1.1",
//                                         "Network Interface",
//                                         "Security Module v1.1",
//                                         "RISCV MTI Toolchain",
//                                         "CPU M7800",
//                                         "MIPS MTI Toolchain",
//                                         "Power Management IP"
//                                     ].map((item, i) => (
//                                         <div key={i} className="flex items-center gap-3">
//                                             <Check className="w-4 h-4 text-emerald-500 shrink-0" strokeWidth={3} />
//                                             <span className="text-sm font-semibold text-neutral-600">{item}</span>
//                                         </div>
//                                     ))}
//                                 </div>
//                                 {/* Incompatible */}
//                                 <div className="space-y-4">
//                                     <h4 className="text-sm font-extrabold text-neutral-800 mb-6">Incompatible</h4>
//                                     {[
//                                         "Codescape Navigator Pro",
//                                         "MIPS DebugConsole Enterprise",
//                                         "proAptiv Simulator Suite",
//                                         "Codescape GNU Tools Package",
//                                         "L Core Bootloader Advanced",
//                                         "P8600 SoftCore Compiler",
//                                         "Advanced Security Module v2.0",
//                                         "HardCore Performance Analyzer",
//                                         "Eclipse Codescape Debugger",
//                                         "RPU Development Tools"
//                                     ].map((item, i) => (
//                                         <div key={i} className="flex items-center gap-3">
//                                             <X className="w-4 h-4 text-red-400 shrink-0" strokeWidth={3} />
//                                             <span className="text-sm font-semibold text-neutral-600">{item}</span>
//                                         </div>
//                                     ))}
//                                 </div>
//                             </div>
//                         </div>
//                     </div>

//                     {/* Release Notes */}
//                     <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
//                         <div className="px-8 py-5">
//                             <h3 className="text-base font-extrabold text-neutral-800">Release Notes</h3>
//                         </div>

//                         <div className="border-t border-border">
//                             {/* Active Accordion (v1.2) */}
//                             <div className="border-b border-border bg-muted/50">
//                                 <div
//                                     className="px-8 py-4 flex justify-between items-center cursor-pointer hover:bg-neutral-100/50 transition-colors"
//                                     onClick={() => setExpandedNotes(expandedNotes === "v1.2" ? "" : "v1.2")}
//                                 >
//                                     <div className="flex items-center gap-2">
//                                         <span className="text-sm font-bold text-neutral-800">v1.2 CPU M6500</span>
//                                         <span className="text-xs font-semibold text-neutral-400">[latest]</span>
//                                     </div>
//                                     {expandedNotes === "v1.2" ? (
//                                         <ChevronUp className="w-5 h-5 text-neutral-400" />
//                                     ) : (
//                                         <ChevronDown className="w-5 h-5 text-neutral-400" />
//                                     )}
//                                 </div>

//                                 {expandedNotes === "v1.2" && (
//                                     <div className="px-8 pb-8 pt-2 space-y-8 animate-in slide-in-from-top-2 fade-in duration-200">
//                                         <div className="text-sm font-medium text-neutral-700">
//                                             <span className="font-bold text-neutral-900">Release Date:</span> April 15, 2025
//                                         </div>

//                                         <div className="space-y-6">
//                                             <h4 className="text-sm font-bold text-neutral-800">What&apos;s New</h4>

//                                             <div className="space-y-2">
//                                                 <h5 className="text-sm font-bold text-neutral-700">Enhanced Performance Features</h5>
//                                                 <ul className="list-disc list-inside text-sm font-medium text-neutral-600 space-y-1 ml-1">
//                                                     <li>Improved branch prediction accuracy by 12% for conditional loops</li>
//                                                     <li>Optimized cache coherency protocol reducing memory latency by 8%</li>
//                                                     <li>Added support for new SIMD instructions (M6500 SIMD EXT)</li>
//                                                 </ul>
//                                             </div>

//                                             <div className="space-y-2">
//                                                 <h5 className="text-sm font-bold text-neutral-700">Power Management Improvements</h5>
//                                                 <ul className="list-disc list-inside text-sm font-medium text-neutral-600 space-y-1 ml-1">
//                                                     <li>Dynamic voltage and frequency scaling (DVFS) now supports 6 power states</li>
//                                                     <li>Reduced idle power consumption by 15% in deep mode</li>
//                                                     <li>Enhanced thermal monitoring with configurable temperature thresholds</li>
//                                                 </ul>
//                                             </div>

//                                             <div className="space-y-2">
//                                                 <h5 className="text-sm font-bold text-neutral-700">Debug and Development Tools</h5>
//                                                 <ul className="list-disc list-inside text-sm font-medium text-neutral-600 space-y-1 ml-1">
//                                                     <li>New real-time trace buffer with 64KB capacity</li>
//                                                     <li>Improved breakpoint handling for multi-threaded applications</li>
//                                                     <li>Enhanced performance counters for cache miss analysis</li>
//                                                 </ul>
//                                             </div>
//                                         </div>

//                                         <div className="space-y-2">
//                                             <h4 className="text-sm font-bold text-neutral-800">Bug Fixes</h4>
//                                             <ul className="list-disc list-inside text-sm font-medium text-neutral-600 space-y-1 ml-1">
//                                                 <li>Fixed issue with floating-point exceptions in edge cases (M6500-2024-039)</li>
//                                                 <li>Resolved timing constraint violations in high-frequency configurations</li>
//                                                 <li>Corrected MMU translation table cache invalidation sequence</li>
//                                                 <li>Fixed rare deadlock condition in multi-core synchronization</li>
//                                             </ul>
//                                         </div>

//                                         <div className="space-y-2">
//                                             <h4 className="text-sm font-bold text-neutral-800">Documentation Updates</h4>
//                                             <ul className="list-disc list-inside text-sm font-medium text-neutral-600 space-y-1 ml-1">
//                                                 <li>Updated integration Guide with new power management examples</li>
//                                                 <li>Added performance tuning best practices document</li>
//                                                 <li>Revised timing closure guidelines for FPGA implementations</li>
//                                                 <li>New application notes for automotive safety applications</li>
//                                             </ul>
//                                         </div>

//                                         <div className="space-y-2">
//                                             <h4 className="text-sm font-bold text-neutral-800">Known Issues</h4>
//                                             <ul className="list-disc list-inside text-sm font-medium text-neutral-600 space-y-1 ml-1 text-neutral-500">
//                                                 <li>Performance counter overflow may occur in configurations above 1.2GHz (workaround available)</li>
//                                                 <li>Debug interface requires firmware update for full trace functionality</li>
//                                             </ul>
//                                         </div>

//                                         <div className="space-y-2">
//                                             <h4 className="text-sm font-bold text-neutral-800">Compatibility</h4>
//                                             <ul className="list-disc list-inside text-sm font-medium text-neutral-600 space-y-1 ml-1">
//                                                 <li>Fully backward compatible with M6500 v1.1 and v1.0</li>
//                                                 <li>Requires toolchain version 2024.3 or later for optimal performance</li>
//                                                 <li>FPGA synthesis tools: Vivado 2023.2+ or Quartus Prime 23.1+</li>
//                                             </ul>
//                                         </div>

//                                         <div className="space-y-2">
//                                             <h4 className="text-sm font-bold text-neutral-800">Support</h4>
//                                             <p className="text-sm font-medium text-neutral-600">
//                                                 For technical questions, contact support@mips.com or visit our documentation portal.
//                                             </p>
//                                         </div>

//                                     </div>
//                                 )}
//                             </div>

//                             {/* Collapsed Accordion (v1.1) */}
//                             <div>
//                                 <div
//                                     className="px-8 py-5 flex justify-between items-center cursor-pointer hover:bg-muted transition-colors"
//                                     onClick={() => setExpandedNotes(expandedNotes === "v1.1" ? "" : "v1.1")}
//                                 >
//                                     <div className="flex items-center gap-2">
//                                         <span className="text-sm font-bold text-neutral-800">v1.1 CPU M6500</span>
//                                     </div>
//                                     {expandedNotes === "v1.1" ? (
//                                         <ChevronUp className="w-5 h-5 text-neutral-400" />
//                                     ) : (
//                                         <ChevronDown className="w-5 h-5 text-neutral-400" />
//                                     )}
//                                 </div>
//                                 {expandedNotes === "v1.1" && (
//                                     <div className="px-8 pb-8 pt-2 space-y-4 animate-in slide-in-from-top-2 fade-in duration-200">
//                                         <p className="text-sm text-neutral-600">Previous release notes content goes here.</p>
//                                     </div>
//                                 )}
//                             </div>
//                         </div>
//                     </div>

//                 </div>
//             </PageContent>
//         </DashboardLayout>
//     );
// }
