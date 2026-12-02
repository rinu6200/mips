// "use client";

// import React from "react";
// import { Card, CardTitle } from "@/components/ui";

// const activityData = [
//   {
//     user: { name: "You", initials: "MJ", colorClass: "bg-emerald-800" },
//     actionParts: ["Created", " troubleshooting guide for ", "CPU M7800"],
//     time: "12m ago",
//   },
//   {
//     user: { name: "Emily Chen", initials: "EC", colorClass: "bg-blue-700" },
//     actionParts: ["Uploaded", " documentation for ", "FPGA Reference Design"],
//     time: "5h ago",
//   },
//   {
//     user: { name: "David Chen", initials: "DC", colorClass: "bg-brand-primary" },
//     actionParts: ["Updated", " documentation for ", "RISCV MTI Toolchain"],
//     time: "2d ago",
//   },
//   {
//     user: { name: "Michael Wong", initials: "MW", colorClass: "bg-purple-800" },
//     actionParts: ["Archived", " benchmark documents for ", "CPU M6500"],
//     time: "2d ago",
//   },
// ];

// export function ProductActivityCard() {
//   return (
//     <Card className="h-full">
//       <CardTitle withBorder>Product Activity</CardTitle>
//       <div className="flex flex-col">
//         {activityData.map((activity, index) => (
//           <div
//             key={index}
//             className="flex items-start justify-between py-3 border-b last:border-0 last:pb-0 first:pt-0"
//           >
//             <div className="flex gap-3">
//               <div
//                 className={`w-9 h-9 rounded-full flex items-center justify-center text-white text-[11px] font-bold shrink-0 ${activity.user.colorClass}`}
//               >
//                 {activity.user.initials}
//               </div>
//               <div className="flex flex-col">
//                 <span className="font-bold text-[14px] text-neutral-900">
//                   {activity.user.name}
//                 </span>
//                 <span className="text-neutral-500 text-[14px] mt-0.5">
//                   <span className="font-semibold text-neutral-700">
//                     {activity.actionParts[0]}
//                   </span>
//                   {activity.actionParts[1]}
//                   <span className="font-semibold text-neutral-700">
//                     {activity.actionParts[2]}
//                   </span>
//                 </span>
//               </div>
//             </div>
//             <div className="text-neutral-400 text-[12px] font-medium whitespace-nowrap mt-1">
//               {activity.time}
//             </div>
//           </div>
//         ))}
//       </div>
//     </Card>
//   );
// }
