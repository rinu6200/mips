// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const metricsData = [
//   {
//     label: "Most accessed",
//     document: "CPU M7800 integration guide",
//     value: "187 views",
//   },
//   {
//     label: "Well-received",
//     document: "Security Module documentation",
//     value: "4.8/5",
//   },
//   {
//     label: "Improvement opportunities",
//     document: "SDK Toolkit documentation",
//     value: "3.2/5",
//   },
//   {
//     label: "Low engagement",
//     document: "FPGA Reference Design",
//     value: "3 viewers",
//   },
// ];

// export function MonthlySnapshot() {
//   return (
//     <Card className="w-full">
//       <CardTitle withBorder>Monthly Content Snapshot</CardTitle>
//       <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
//         {metricsData.map((metric, index) => (
//           <div key={index} className="flex flex-col gap-1">
//             <span className="text-sm font-semibold text-neutral-900">
//               {metric.label}
//             </span>
//             <span className="text-sm text-neutral-500 mb-1">
//               {metric.document}
//             </span>
//             <span className="text-xl font-bold text-brand-primary">
//               {metric.value}
//             </span>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
