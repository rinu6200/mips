
// "use client";

// import React from "react";
// import { ChevronDown, Download } from "lucide-react";
// import { Card } from "@/components/ui";

// interface ActivityItemProps {
//   avatar: string | React.ReactNode;
//   user: string;
//   action: string;
//   detail?: string;
//   timestamp: string;
//   avatarColor?: string;
// }

// function ActivityItem({ avatar, user, action, detail, timestamp, avatarColor = "bg-purple-600" }: ActivityItemProps) {
//   return (
//     <div className="flex items-center justify-between py-6 px-6 group hover:bg-muted/50 transition-all border-b border-border last:border-0">
//       <div className="flex items-center gap-4">
//         <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shadow-sm ring-1 ring-white/20 ${avatarColor}`}>
//           {avatar}
//         </div>
//         <div>
//           <div className="text-sm font-bold text-neutral-900 flex items-center gap-1.5">
//             {user}: <span className="font-medium text-neutral-500">{action}</span>
//             {detail && (
//               <>
//                 <span className="text-neutral-300 mx-1">·</span>
//                 <span className="text-neutral-400 font-medium">{detail}</span>
//               </>
//             )}
//           </div>
//         </div>
//       </div>
//       <div className="text-xs font-bold text-neutral-400">
//         {timestamp}
//       </div>
//     </div>
//   );
// }

// export function ProjectActivityTab() {
//   return (
//     <Card className="!p-0 overflow-hidden shadow-sm mt-6">
//       <div className="p-6 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-4">
//         <h3 className="text-lg font-bold text-neutral-900">Activity</h3>
//         <div className="flex flex-wrap items-center gap-2">
//           <FilterSelect label="All Activities" options={[]} />
//           <FilterSelect label="All Users" options={[]} />
//           <FilterSelect label="Oldest First" options={["Newest First"]} />
//           <button className="flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-900 hover:bg-muted transition-all shadow-sm">
//             <span>Export Activity Log</span>
//           </button>
//         </div>
//       </div>

//       <div className="divide-y divide-gray-50">
//         <ActivityItem
//           avatar="JD"
//           user="John Davis (Customer)"
//           action="Ticket created"
//           detail="Priority: Urgent"
//           timestamp="Apr 29, 2025 - 14:15"
//           avatarColor="bg-[#581c87]"
//         />
//         <ActivityItem
//           avatar="KM"
//           user="Kurt Martin"
//           action="Internal note added"
//           detail="@Matt Johnson mentioned"
//           timestamp="Apr 29, 2025 - 14:14"
//           avatarColor="bg-[#92400e]"
//         />
//         <ActivityItem
//           avatar="MJ"
//           user="Matt Johnson (me)"
//           action="External response sent"
//           timestamp="Apr 27, 2025 - 12:45"
//           avatarColor="bg-emerald-600"
//         />
//         <ActivityItem
//           avatar="KM"
//           user="Kurt Martin"
//           action="Ticket assigned"
//           detail="to Matt Johnson (me)"
//           timestamp="Apr 27, 2025 - 13:15"
//           avatarColor="bg-[#92400e]"
//         />
//         <ActivityItem
//           avatar={<img src="/favicon.ico" alt="system" className="w-5 h-5 invert p-0.5" />}
//           user="System"
//           action="Status changed"
//           detail="Open to In Progress"
//           timestamp="Apr 27, 2025 - 13:15"
//           avatarColor="bg-card border border-border ring-neutral-100"
//         />
//       </div>
//     </Card>
//   );
// }

// function FilterSelect({ label, options }: { label: string; options: string[] }) {
//   return (
//     <div className="relative group">
//       <select className="appearance-none pl-4 pr-10 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card cursor-pointer font-bold text-neutral-900 shadow-sm transition-all whitespace-nowrap">
//         <option value="">{label}</option>
//         {options.map((opt) => (
//           <option key={opt} value={opt}>{opt}</option>
//         ))}
//       </select>
//       <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none group-focus-within:text-brand-primary transition-colors" />
//     </div>
//   );
// }
