// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const metricsData = [
//   { label: "Total Products", value: "156" },
//   { label: "Ready for Delivery", value: "28" },
//   { label: "Needing Documentation", value: "13" },
//   { label: "Pending Publication", value: "7" },
// ];

// export function ProductPortfolioSummary() {
//   return (
//     <Card className="w-full">
//       <CardTitle withBorder>Product Portfolio Summary</CardTitle>
//       <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
//         {metricsData.map((metric, index) => (
//           <div key={index} className="flex flex-col gap-1">
//             <span className="text-sm font-semibold text-neutral-900">
//               {metric.label}
//             </span>
//             <span className="text-3xl font-bold text-brand-primary">
//               {metric.value}
//             </span>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
