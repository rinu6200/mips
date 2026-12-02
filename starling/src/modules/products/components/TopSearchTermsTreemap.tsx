// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   {
//     term: "Power Consumption",
//     count: 245,
//     colSpan: "col-span-2",
//     rowSpan: "row-span-2",
//     bg: "bg-[#1f2937]",
//     textCol: "text-white",
//   },
//   {
//     term: "Power Management",
//     count: 189,
//     colSpan: "col-span-1",
//     rowSpan: "row-span-1",
//     bg: "bg-[#374151]",
//     textCol: "text-white",
//   },
//   {
//     term: "Integration Guide",
//     count: 156,
//     colSpan: "col-span-1",
//     rowSpan: "row-span-1",
//     bg: "bg-[#4b5563]",
//     textCol: "text-white",
//   },
//   {
//     term: "v4.5",
//     count: 132,
//     colSpan: "col-span-1",
//     rowSpan: "row-span-1",
//     bg: "bg-[#6b7280]",
//     textCol: "text-white",
//   },
//   {
//     term: "API Documentation",
//     count: 101,
//     colSpan: "col-span-1",
//     rowSpan: "row-span-1",
//     bg: "bg-[#9ca3af]",
//     textCol: "text-neutral-900",
//   },
//   {
//     term: "Compiler",
//     count: 98,
//     colSpan: "col-span-1",
//     rowSpan: "row-span-1",
//     bg: "bg-[#cbd5e1]",
//     textCol: "text-neutral-900",
//   },
//   {
//     term: "Debugging Tools",
//     count: 95,
//     colSpan: "col-span-1",
//     rowSpan: "row-span-1",
//     bg: "bg-[#e2e8f0]",
//     textCol: "text-neutral-900",
//   },
//   {
//     term: "Reference Design",
//     count: 82,
//     colSpan: "col-span-1",
//     rowSpan: "row-span-1",
//     bg: "bg-[#f1f5f9]",
//     textCol: "text-neutral-900",
//   },
//   {
//     term: "Performance Benchmarks",
//     count: 81,
//     colSpan: "col-span-1",
//     rowSpan: "row-span-1",
//     bg: "bg-card border text-neutral-900",
//   },
// ];

// export function TopSearchTermsTreemap() {
//   return (
//     <Card className="h-full">
//       <CardTitle className="mb-6">Top Search Terms</CardTitle>
//       <div className="grid grid-cols-2 sm:grid-cols-4 grid-rows-3 gap-[1px] bg-card h-[280px]">
//         {data.map((item, index) => (
//           <div
//             key={index}
//             className={`group p-4 flex flex-col justify-between transition-opacity hover:opacity-90 cursor-pointer ${item.colSpan} ${item.rowSpan} ${item.bg} ${item.textCol}`}
//           >
//             <span className={`text-sm font-semibold truncate`}>
//               {item.term}
//             </span>
//             <span className={`text-2xl font-bold`}>{item.count}</span>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
