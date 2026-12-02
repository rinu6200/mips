// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const data = [
//   {
//     month: "Dec",
//     value: 18,
//     colorClass: "bg-[#f3e8ff]",
//     textClass: "text-neutral-900",
//   }, // purple-100
//   {
//     month: "Jan",
//     value: 23,
//     colorClass: "bg-[#f3e8ff]",
//     textClass: "text-neutral-900",
//   }, // purple-100
//   {
//     month: "Feb",
//     value: 31,
//     colorClass: "bg-[#f3e8ff]",
//     textClass: "text-neutral-900",
//   }, // purple-100
//   {
//     month: "Mar",
//     value: 28,
//     colorClass: "bg-[#f3e8ff]",
//     textClass: "text-neutral-900",
//   }, // purple-100
//   {
//     month: "Apr",
//     value: 42,
//     colorClass: "bg-[#f3e8ff]",
//     textClass: "text-neutral-900",
//   }, // purple-100
//   {
//     month: "May",
//     value: 38,
//     colorClass: "bg-[#9333ea]",
//     textClass: "text-white",
//   }, // purple-600
// ];

// export function MonthlyDeliveryTrendChart() {
//   const maxVal = Math.max(...data.map((d) => d.value));

//   return (
//     <Card className="h-full flex flex-col">
//       <CardTitle className="mb-8">Monthly Delivery Trend</CardTitle>
//       <div className="flex-1 flex flex-col justify-end mt-4 min-h-[200px]">
//         <div className="flex justify-between items-end gap-2 sm:gap-4 flex-1 pb-4">
//           {data.map((item, index) => {
//             const heightPercent = Math.max((item.value / maxVal) * 100, 5); // Ensure at least 5% height
//             return (
//               <div
//                 key={index}
//                 className="flex flex-col items-center gap-2 flex-1"
//               >
//                 <span className="text-sm font-bold text-neutral-900">
//                   {item.value}
//                 </span>
//                 <div
//                   className={`w-full max-w-[48px] rounded-t-sm transition-all duration-300 ${item.colorClass}`}
//                   style={{ height: `${heightPercent}%`, minHeight: "1px" }}
//                 ></div>
//               </div>
//             );
//           })}
//         </div>
//         <div className="flex justify-between items-center border-t border-border pt-4 gap-2 sm:gap-4">
//           {data.map((item, index) => (
//             <div
//               key={index}
//               className="text-xs font-semibold text-neutral-600 text-center flex-1"
//             >
//               {item.month}
//             </div>
//           ))}
//         </div>
//       </div>
//     </Card>
//   );
// }
