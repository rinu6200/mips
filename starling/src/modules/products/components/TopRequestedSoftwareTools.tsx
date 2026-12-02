// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   { label: "SDK", value: 45, color: "bg-purple-600" },
//   { label: "Compiler", value: 35, color: "bg-purple-200" },
//   { label: "Simulator", value: 20, color: "bg-purple-100" },
// ];

// export function TopRequestedSoftwareTools() {
//   const maxValue = 50;

//   return (
//     <Card className="h-full flex flex-col p-6 rounded-2xl border border-border shadow-sm min-h-[350px]">
//       <CardTitle className="text-base font-bold text-neutral-800 mb-12 font-semibold">
//         Top Requested Software Tools This Month
//       </CardTitle>
//       <div className="flex-1 flex items-end justify-center gap-12 pb-6">
//         {data.map((item, index) => (
//           <div key={index} className="flex flex-col items-center gap-4 group">
//             <div className="flex flex-col items-center gap-1">
//               <span className="text-sm font-bold text-neutral-700">{item.value} times</span>
//               <div
//                 className={`w-14 rounded-t-sm transition-all duration-1000 group-hover:brightness-110 ${item.color}`}
//                 style={{ height: `${(item.value / maxValue) * 160}px` }}
//               ></div>
//             </div>
//             <span className="text-sm font-semibold text-neutral-500">{item.label}</span>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
