// "use client";

// import React, { useState } from "react";
// import { Search } from "lucide-react";
// import { CatalogProductLineCard } from "../components/CatalogProductLineCard";

// const FILTER_SECTIONS = [
//   {
//     title: "Line",
//     options: ["Sense", "Think", "Act"],
//   },
//   {
//     title: "Type",
//     options: ["SDK", "Compiler", "Simulator"],
//   },
//   {
//     title: "Processor",
//     options: ["32", "64"],
//   },
//   {
//     title: "Safety & Compliance",
//     options: ["Functional Safety (FuSa)", "Security Features", "Real-Time Capabilities", "AUTOSAR Compliance"],
//   },
//   {
//     title: "Performance Feature",
//     options: ["Multi-core Support", "Hardware Acceleration", "Low Power/Energy Efficient", "High Performance"],
//   },
// ];

// export function MipsProductCatalogTab() {
//   const [searchQuery, setSearchQuery] = useState("");
//   const [selectedFilters, setSelectedFilters] = useState<string[]>([]);

//   const handleFilterToggle = (option: string) => {
//     setSelectedFilters((prev) =>
//       prev.includes(option) ? prev.filter((o) => o !== option) : [...prev, option]
//     );
//   };

//   return (
//     <div className="flex flex-col lg:flex-row gap-8 pb-20">

//       {/* 1. Left Sidebar: Filters */}
//       <aside className="w-full lg:w-64 shrink-0 space-y-8">
//         <div className="flex items-center justify-between mb-4">
//           <h2 className="text-lg font-bold text-neutral-800">Filters</h2>
//         </div>

//         {FILTER_SECTIONS.map((section) => (
//           <div key={section.title} className="space-y-4">
//             <h3 className="text-sm font-bold text-neutral-900">{section.title}</h3>
//             <div className="flex flex-col gap-2.5">
//               {section.options.map((option) => (
//                 <label key={option} className="flex items-center gap-2.5 group cursor-pointer">
//                   <div className="relative flex items-center justify-center">
//                     <input
//                       type="checkbox"
//                       className="peer appearance-none w-4 h-4 border border-border rounded checked:bg-brand-primary checked:border-brand-primary transition-all cursor-pointer"
//                       checked={selectedFilters.includes(option)}
//                       onChange={() => handleFilterToggle(option)}
//                     />
//                     <svg viewBox="0 0 24 24" fill="none" className="absolute w-3 h-3 text-white pointer-events-none hidden peer-checked:block" stroke="currentColor" strokeWidth="4">
//                       <path d="M20 6L9 17L4 12" strokeLinecap="round" strokeLinejoin="round" />
//                     </svg>
//                   </div>
//                   <span className="text-sm font-medium text-neutral-600 group-hover:text-neutral-900 transition-colors">
//                     {option}
//                   </span>
//                 </label>
//               ))}
//             </div>
//           </div>
//         ))}
//       </aside>

//       {/* 2. Main Content Area */}
//       <main className="flex-1 space-y-8">
//         {/* Results Info & Search */}
//         <div className="flex flex-col gap-4">
//           <div className="flex items-center justify-between">
//             <span className="text-sm font-bold text-neutral-800 italic">30 Results</span>
//           </div>
//           <div className="relative w-full max-w-sm">
//             <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
//             <input
//               type="text"
//               placeholder="Search products"
//               value={searchQuery}
//               onChange={(e) => setSearchQuery(e.target.value)}
//               className="w-full pl-10 pr-4 py-2 border border-border rounded focus:outline-none focus:ring-1 focus:ring-brand-primary focus:border-brand-primary text-sm bg-card"
//             />
//           </div>
//         </div>

//         {/* Product Cards */}
//         <div className="flex flex-col gap-8">
//           {/* Think Line */}
//           <CatalogProductLineCard
//             lineTitle="Think line"
//             tagline="Edge acceleration for mixture-of-experts AI models"
//             description="The MIPS Think product line of AI engines will enable mixture-of-experts inference at the edge"
//             mockup={{
//               line: "THINK",
//               model: "S8250",
//               accentColor: "bg-brand-primary",
//               accentHex: "#FF6012"
//             }}
//             taglineColor="text-brand-primary"
//             products={[
//               "S8250 Enhanced", "S8200-Pro", "S8300 Series", "S8200-LX", "S8150 Compact",
//               "S8200-AI", "S8500 Advanced", "S8200-RT (Real-Time)", "S8100 Lite", "S8200-HS (High Security)"
//             ]}
//           />

//           {/* Sense Line */}
//           <CatalogProductLineCard
//             lineTitle="Sense Line"
//             tagline="Safety capable data movement engines for physical AI platforms"
//             description="The MIPS Sense product line of data movement engines enables autonomous platforms to rapidly process data"
//             mockup={{
//               line: "SENSE",
//               model: "P8700",
//               accentColor: "bg-cyan-500",
//               accentHex: "#06b6d4"
//             }}
//             taglineColor="text-cyan-600"
//             products={[
//               "P8700 Enhanced", "P8700-Pro", "I8600 Series", "I8600-LX", "I8500 Compact",
//               "I8500-AI", "I8500 Advanced", "I8500-RT (Real-Time)", "I8500 Lite", "I8500-HS (High Security)"
//             ]}
//           />

//           {/* Act Line */}
//           <CatalogProductLineCard
//             lineTitle="Act Line"
//             tagline="Precise control for dexterous robots and efficient vehicles"
//             description="The MIPS Act product lines of real-time compute enables precise motor control and increased efficiency for physical AI systems"
//             mockup={{
//               line: "ACT",
//               model: "P8500",
//               accentColor: "bg-yellow-500",
//               accentHex: "#eab308"
//             }}
//             taglineColor="text-yellow-600"
//             products={[
//               "M8500 Enhanced", "M8500-Pro", "M8500 Series", "M8500-LX", "M8500 Compact",
//               "M8500-AI", "M8500 Advanced", "M8500-RT (Real-Time)", "M8500 Lite", "M8500-HS (High Security)"
//             ]}
//           />
//         </div>
//       </main>
//     </div>
//   );
// }
