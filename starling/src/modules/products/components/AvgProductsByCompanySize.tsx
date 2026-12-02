// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   { label: "Enterprise", sub: "(500+ employees)", value: 18, color: "bg-orange-600" },
//   { label: "Mid-size", sub: "(100-499 employees)", value: 12, color: "bg-orange-200" },
//   { label: "Small", sub: "(1-99 employees)", value: 7, color: "bg-orange-100" },
// ];

// export function AvgProductsByCompanySize() {
//   const maxValue = 20;

//   return (
//     <Card className="h-full flex flex-col p-6 rounded-2xl border border-border shadow-sm min-h-[350px]">
//       <CardTitle className="text-base font-bold text-neutral-800 mb-12 font-semibold">
//         Avg Products # by Company Size
//       </CardTitle>
//       <div className="flex-1 flex items-end justify-center gap-10 pb-6">
//         {data.map((item, index) => (
//           <div key={index} className="flex flex-col items-center gap-4 group">
//             <div className="flex flex-col items-center gap-1">
//               <span className="text-sm font-bold text-neutral-700">{item.value} products</span>
//               <div
//                 className={`w-14 rounded-t-sm transition-all duration-1000 group-hover:brightness-110 ${item.color}`}
//                 style={{ height: `${(item.value / maxValue) * 160}px` }}
//               ></div>
//             </div>
//             <div className="text-center">
//               <span className="text-xs font-bold text-neutral-600 block">{item.label}</span>
//               <span className="text-[10px] text-neutral-400 block whitespace-nowrap">{item.sub}</span>
//             </div>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
