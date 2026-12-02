// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   { label: "Getting Started", value: 28, color: "bg-[#db2777]", hex: "#db2777" },
//   { label: "Integration Guides", value: 24, color: "bg-[#4f46e5]", hex: "#4f46e5" },
//   { label: "Application Notes", value: 22, color: "bg-[#0ea5e9]", hex: "#0ea5e9" },
//   { label: "Software Docs", value: 16, color: "bg-[#10b981]", hex: "#10b981" },
//   { label: "Reference Materials", value: 10, color: "bg-[#f59e0b]", hex: "#f59e0b" },
// ];

// export function DocumentationUsageBreakdown() {
//   let currentPercentage = 0;
//   const gradientStops = data
//     .map((item) => {
//       const start = currentPercentage;
//       currentPercentage += item.value;
//       const end = currentPercentage;
//       return `${item.hex} ${start}% ${end}%`;
//     })
//     .join(", ");

//   return (
//     <Card className="h-full flex flex-col p-6 rounded-2xl border border-border shadow-sm min-h-[350px]">
//       <CardTitle className="text-base font-bold text-neutral-800 mb-8 font-semibold">
//         Documentation Usage Breakdown
//       </CardTitle>
//       <div className="relative w-36 h-36 mx-auto mb-10 group transition-transform duration-500 hover:scale-105">
//         <div
//           className="w-full h-full rounded-full shadow-lg"
//           style={{ background: `conic-gradient(${gradientStops})` }}
//         ></div>
//         <div className="absolute inset-0 m-auto w-24 h-24 bg-card rounded-full flex items-center justify-center shadow-inner">
//           <span className="text-xl font-black text-neutral-800">100%</span>
//         </div>
//       </div>

//       <div className="grid grid-cols-2 gap-x-4 gap-y-3 w-full mt-auto">
//         {data.map((item, index) => (
//           <div key={index} className="flex items-center justify-between text-xs font-semibold">
//             <div className="flex items-center gap-2">
//               <div className={`w-2.5 h-2.5 rounded-full ${item.color}`}></div>
//               <span className="text-neutral-600 truncate">{item.label}</span>
//             </div>
//             <span className="text-neutral-900 ml-1">{item.value}%</span>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
