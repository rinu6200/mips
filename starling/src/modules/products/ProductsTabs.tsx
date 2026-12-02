// "use client";

// import React, { useState } from "react";
// import { OverviewTab } from "./tabs/OverviewTab";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { Box, HelpCircle } from "lucide-react";
// import { MetricsTab } from "./tabs/MetricsTab";
// import { ProductsTab } from "./tabs/ProductsTab";
// import { EngagementInsightsTab } from "./tabs/EngagementInsightsTab";
// import { MipsProductCatalogTab } from "./tabs/MipsProductCatalogTab";

// const TABS = ["Overview", "My Products", "Metrics", "Engagement Insights", "MIPS Product Catalog"];

// // Placeholder card for unimplemented tabs
// function PlaceholderTab({
//   title,
//   description,
//   icon: Icon,
// }: {
//   title: string;
//   description: string;
//   icon: React.FC<{ className?: string }>;
// }) {
//   return (
//     <div className="bg-card rounded-2xl border border-border p-10 flex flex-col items-center text-center gap-4 mt-8">
//       <div className="w-14 h-14 rounded-full bg-neutral-100 flex items-center justify-center">
//         <Icon className="w-7 h-7 text-neutral-400" />
//       </div>
//       <div>
//         <h3 className="text-base font-bold text-neutral-900 mb-1">{title}</h3>
//         <p className="text-sm text-neutral-500 max-w-xs">{description}</p>
//       </div>
//     </div>
//   );
// }

// export function ProductsTabs() {
//   const [activeTab, setActiveTab] = useState("Overview");

//   return (
//     <>
//       <PageHeader containerClassName="border-b border-border" className="">
//         <div className="flex gap-8 overflow-x-auto no-scrollbar">
//           {TABS.map((tab) => (
//             <button
//               key={tab}
//               onClick={() => setActiveTab(tab)}
//               className={`py-3 border-b-2 text-sm font-semibold transition-colors whitespace-nowrap ${activeTab === tab
//                 ? "border-pink-600 text-neutral-900"
//                 : "border-transparent text-neutral-500 hover:text-neutral-700 hover:border-border"
//                 }`}
//             >
//               {tab}
//             </button>
//           ))}
//         </div>
//       </PageHeader>
//       <div className="py-8">
//         {activeTab === "Overview" && <OverviewTab />}
//         {activeTab === "My Products" && <ProductsTab />}
//         {activeTab === "Metrics" && <MetricsTab />}
//         {activeTab === "Engagement Insights" && <EngagementInsightsTab />}
//         {activeTab === "MIPS Product Catalog" && <MipsProductCatalogTab />}
//       </div>
//     </>
//   );
// }
