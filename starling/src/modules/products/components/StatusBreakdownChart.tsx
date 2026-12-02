// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   {
//     status: "Maintenance",
//     percentage: 41,
//     color: "bg-brand-primary",
//     hex: "#FF6012",
//   }, // brand-primary
//   {
//     status: "Development",
//     percentage: 29,
//     color: "bg-purple-600",
//     hex: "#9333ea",
//   }, // purple-600
//   {
//     status: "Ready for Delivery",
//     percentage: 18,
//     color: "bg-blue-600",
//     hex: "#2563eb",
//   }, // blue-600
//   {
//     status: "Missing Files",
//     percentage: 8,
//     color: "bg-emerald-600",
//     hex: "#059669",
//   }, // emerald-600
//   { status: "Pending", percentage: 4, color: "bg-amber-500", hex: "#f59e0b" }, // amber-500
// ];

// export function StatusBreakdownChart() {
//   // Generate conic gradient string based on percentages
//   let currentPercentage = 0;
//   const gradientStops = data
//     .map((item) => {
//       const start = currentPercentage;
//       currentPercentage += item.percentage;
//       const end = currentPercentage;
//       return `${item.hex} ${start}% ${end}%`;
//     })
//     .join(", ");

//   return (
//     <Card className="h-full flex flex-col items-center">
//       <CardTitle className="mb-6 w-full text-left">Status Breakdown</CardTitle>

//       <div className="relative w-48 h-48 mb-8 mt-2">
//         {/* Donut Chart background using conic gradient */}
//         <div
//           className="w-full h-full rounded-full"
//           style={{ background: `conic-gradient(${gradientStops})` }}
//         ></div>
//         {/* Donut Chart inner circle hole */}
//         <div className="absolute inset-0 m-auto w-32 h-32 bg-card rounded-full"></div>
//       </div>

//       <div className="grid grid-cols-2 gap-x-6 gap-y-3 w-full mt-auto">
//         {data.map((item, index) => (
//           <div
//             key={index}
//             className="flex items-center justify-between text-sm"
//           >
//             <div className="flex items-center gap-2">
//               <div className={`w-2.5 h-2.5 rounded-full ${item.color}`}></div>
//               <span className="text-neutral-600 font-medium truncate">
//                 {item.status}
//               </span>
//             </div>
//             <span className="font-bold text-neutral-900">{item.percentage}%</span>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
