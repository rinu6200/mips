// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   { product: "CPU M7800", completion: 95, colorClass: "bg-emerald-500" },
//   { product: "proAptiv P5600", completion: 92, colorClass: "bg-emerald-500" },
//   {
//     product: "I-Core Development Kit",
//     completion: 87,
//     colorClass: "bg-emerald-500",
//   },
//   {
//     product: "Network Interface v4.5",
//     completion: 78,
//     colorClass: "bg-emerald-500",
//   },
//   {
//     product: "Security Module v3.0",
//     completion: 67,
//     colorClass: "bg-emerald-500",
//   },
// ];

// export function ApproachingDeliveryList() {
//   return (
//     <Card className="h-full">
//       <CardTitle className="mb-6">Approaching Delivery</CardTitle>
//       <div className="flex flex-col gap-5">
//         {data.map((item, index) => (
//           <div key={index} className="flex flex-col gap-2">
//             <div className="flex justify-between items-center text-sm">
//               <span className="font-semibold text-neutral-900">
//                 {item.product}
//               </span>
//               <span className="font-bold text-neutral-900">
//                 {item.completion}%
//               </span>
//             </div>
//             <div className="w-full bg-emerald-100 rounded-full h-2">
//               <div
//                 className={`${item.colorClass} h-2 rounded-full`}
//                 style={{ width: `${item.completion}%` }}
//               ></div>
//             </div>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
