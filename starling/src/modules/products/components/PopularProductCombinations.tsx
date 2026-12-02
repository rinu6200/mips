// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   {
//     label: "S8200 + AUTOSAR SDK",
//     count: "340+ companies",
//     percentage: 100,
//   },
//   {
//     label: "M7800 + Codescape Debugger",
//     count: "280+ companies",
//     percentage: 82.4,
//   },
//   {
//     label: "Security Module + Power Management",
//     count: "220+ companies",
//     percentage: 64.7,
//   },
//   {
//     label: "S8200 + M7800",
//     count: "190+ companies",
//     percentage: 55.9,
//   },
// ];

// export function PopularProductCombinations() {
//   return (
//     <Card className="h-full flex flex-col p-6 rounded-2xl border border-border shadow-sm">
//       <CardTitle className="text-base font-bold text-neutral-800 mb-6 font-semibold">
//         Popular Product Combinations
//       </CardTitle>
//       <div className="flex flex-col gap-3.5 flex-1">
//         {data.map((item, index) => (
//           <div key={index} className="group relative h-12 flex items-center">
//             <div className="absolute inset-0 bg-brand-primary/10 rounded-lg group-hover:bg-brand-primary/20 transition-colors"></div>
//             <div
//               className="absolute inset-y-0 left-0 bg-brand-primary/90 rounded-l-lg rounded-r-none transition-all duration-700"
//               style={{ width: `${item.percentage}%` }}
//             >
//               <div className="flex items-center h-full px-4 w-full">
//                 <span className="text-sm font-bold text-white truncate w-full">
//                   {item.label}
//                 </span>
//               </div>
//             </div>
//             {/* Value Tag */}
//             <div className="absolute right-3 bg-card/90 backdrop-blur-sm border border-brand-primary/20 px-2 py-0.5 rounded-md shadow-sm">
//               <span className="text-[11px] font-black text-brand-primary whitespace-nowrap">
//                 {item.count}
//               </span>
//             </div>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
