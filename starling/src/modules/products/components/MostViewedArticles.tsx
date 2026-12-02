// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   {
//     label: "Physical AI Implementation Guide",
//     count: "2,340 views",
//     percentage: 100,
//   },
//   {
//     label: "Multi-Core Debugging Best Practices",
//     count: "1,890 views",
//     percentage: 80.7,
//   },
//   {
//     label: "FuSa Compliance Checklist",
//     count: "1,650 views",
//     percentage: 70.5,
//   },
//   {
//     label: "Power Optimization Techniques",
//     count: "1,420 views",
//     percentage: 60.7,
//   },
// ];

// export function MostViewedArticles() {
//   return (
//     <Card className="h-full flex flex-col p-6 rounded-2xl border border-border shadow-sm">
//       <CardTitle className="text-base font-bold text-neutral-800 mb-6 font-semibold">
//         Most Viewed Articles This Month
//       </CardTitle>
//       <div className="flex flex-col gap-3.5 flex-1">
//         {data.map((item, index) => (
//           <div key={index} className="group relative h-12 flex items-center">
//             <div className="absolute inset-0 bg-blue-100/50 rounded-lg group-hover:bg-blue-100 transition-colors"></div>
//             <div
//               className="absolute inset-y-0 left-0 bg-blue-600/90 rounded-l-lg rounded-r-none transition-all duration-700"
//               style={{ width: `${item.percentage}%` }}
//             >
//               <div className="flex items-center h-full px-4 w-full">
//                 <span className="text-sm font-bold text-white truncate w-full">
//                   {item.label}
//                 </span>
//               </div>
//             </div>
//             {/* Value Tag */}
//             <div className="absolute right-3 bg-card/90 backdrop-blur-sm border border-blue-200 px-2 py-0.5 rounded-md shadow-sm">
//               <span className="text-[11px] font-black text-blue-700 whitespace-nowrap">
//                 {item.count}
//               </span>
//             </div>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
