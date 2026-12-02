// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   {
//     product: "Codescape Navigator Pro",
//     count: 37,
//     colorClass: "bg-blue-600",
//     textClass: "text-white",
//   },
//   {
//     product: "MIPS DebugConsole Enterprise",
//     count: 33,
//     colorClass: "bg-blue-100",
//     textClass: "text-neutral-900",
//   },
//   {
//     product: "proAptiv Simulator Suite",
//     count: 29,
//     colorClass: "bg-blue-100/70",
//     textClass: "text-neutral-900",
//   },
//   {
//     product: "RPU Development Tools",
//     count: 26,
//     colorClass: "bg-blue-50",
//     textClass: "text-neutral-900",
//   },
// ];

// const maxCount = 40; // Base the width purely on percentage of an estimated max

// export function MostDeliveredProductsChart() {
//   return (
//     <Card className="h-full flex flex-col">
//       <CardTitle className="mb-6">Most Delivered Products</CardTitle>
//       <div className="flex flex-col gap-4 flex-1 justify-center">
//         {data.map((item, index) => {
//           const widthPercent = (item.count / maxCount) * 100;
//           return (
//             <div key={index} className="flex items-center gap-3">
//               <div className="flex-1">
//                 <div
//                   className={`relative px-4 py-3 rounded text-sm font-semibold transition-all ${item.colorClass} ${item.textClass}`}
//                   style={{ width: `${widthPercent}%` }}
//                 >
//                   <span className="truncate block pr-2">{item.product}</span>
//                 </div>
//               </div>
//               <span className="text-sm font-bold text-neutral-900 w-6 text-right shrink-0">
//                 {item.count}
//               </span>
//             </div>
//           );
//         })}
//       </div>
//     </Card>
//   );
// }
