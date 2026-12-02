// "use client";

// import React from "react";
// import { Card, CardTitle, ListItem } from "@/components/ui";
// import { Cpu, Shield, Code, Zap, ChevronRight } from "lucide-react";

// const mockData = [
//   {
//     title: "CPU M7800",
//     lastVisited: "12m ago",
//     icon: Cpu,
//     iconColor: "text-brand-primary",
//     iconBgColor: "bg-brand-primary/10",
//   },
//   {
//     title: "Android Security Module v1.1",
//     lastVisited: "3h ago",
//     icon: Shield,
//     iconColor: "text-brand-primary",
//     iconBgColor: "bg-brand-primary/10",
//   },
//   {
//     title: "MIPS MIT Toolchain",
//     lastVisited: "2d ago",
//     icon: Code,
//     iconColor: "text-brand-primary",
//     iconBgColor: "bg-brand-primary/10",
//   },
//   {
//     title: "Power Management IP",
//     lastVisited: "5d ago",
//     icon: Zap,
//     iconColor: "text-brand-primary",
//     iconBgColor: "bg-brand-primary/10",
//   },
// ];

// export function JumpBackInCard() {
//   return (
//     <Card className="h-full">
//       <CardTitle withBorder>Jump Back In</CardTitle>
//       <div className="flex flex-col">
//         {mockData.map((item, index) => (
//           <ListItem
//             key={index}
//             icon={item.icon}
//             iconColor={item.iconColor}
//             iconBgColor={item.iconBgColor}
//             title={item.title}
//             description={`Last visited: ${item.lastVisited}`}
//             className="hover:bg-muted cursor-pointer px-2 -mx-2 rounded-lg transition-colors"
//             rightElement={<ChevronRight className="w-5 h-5 text-neutral-400" />}
//           />
//         ))}
//       </div>
//     </Card>
//   );
// }
