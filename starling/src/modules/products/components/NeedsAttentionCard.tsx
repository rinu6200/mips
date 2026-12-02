// "use client";

// import React from "react";
// import { Card, CardTitle, ListItem } from "@/components/ui";
// import {
//   AlertTriangle,
//   FileText,
//   AlertCircle,
//   Search,
//   ChevronRight,
// } from "lucide-react";

// const needsAttentionData = [
//   {
//     title: "SDK Toolkit v2.1",
//     description: "Received 5 support tickets this month",
//     icon: AlertTriangle,
//   },
//   {
//     title: "Android 15 Network Interface",
//     description: "Missing timing specifications documentation",
//     icon: FileText,
//   },
//   {
//     title: "Advanced Security Module v2.0",
//     description: "Documentation complete but unpublished",
//     icon: AlertCircle,
//   },
//   {
//     title: "Power Management IP",
//     description: "Search trends increased 35% in support center",
//     icon: Search,
//   },
// ];

// export function NeedsAttentionCard() {
//   return (
//     <Card variant="warning">
//       <CardTitle withBorder>Needs Attention</CardTitle>
//       <div className="flex flex-col">
//         {needsAttentionData.map((item, index) => (
//           <ListItem
//             key={index}
//             icon={item.icon}
//             iconColor="text-amber-700"
//             iconBgColor="bg-[#FEEE95]"
//             title={item.title}
//             description={item.description}
//             className="border-[#EAAA08]/50 hover:bg-[#FDF6B2] cursor-pointer px-2 -mx-2 rounded-lg transition-colors"
//             rightElement={<ChevronRight className="w-5 h-5 text-neutral-400" />}
//           />
//         ))}
//       </div>
//     </Card>
//   );
// }
