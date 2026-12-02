// "use client";

// import React from "react";
// import { Columns, HeartPulse, Library, ChevronRight } from "lucide-react";

// const actionsData = [
//   {
//     title: "Version Compare",
//     description: "Compare documentation across versions",
//     icon: Columns,
//   },
//   {
//     title: "Content Health Check",
//     description: "Analyze documentation completeness",
//     icon: HeartPulse,
//   },
//   {
//     title: "Documentation Library",
//     description: "Access documentation templates",
//     icon: Library,
//   },
// ];

// export function HandyActions() {
//   return (
//     <div className="w-full">
//       <h3 className="text-lg font-bold text-neutral-900 mb-4 px-1">
//         Handy Actions
//       </h3>
//       <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
//         {actionsData.map((action, index) => (
//           <button
//             key={index}
//             className="flex flex-row items-center text-left p-6 bg-card border border-border rounded-2xl hover:border-border hover:shadow-sm transition-all group"
//           >
//             <div className="p-2.5 rounded-lg bg-neutral-100 self-start mr-4 shrink-0 transition-colors">
//               <action.icon className="w-5 h-5 text-neutral-600" />
//             </div>
//             <div className="flex-1 pr-4">
//               <h4 className="font-bold text-neutral-900 mb-1">{action.title}</h4>
//               <p className="text-sm text-neutral-500 line-clamp-1">
//                 {action.description}
//               </p>
//             </div>
//             <div className="shrink-0 text-neutral-400 group-hover:text-neutral-600 transition-colors self-center">
//               <ChevronRight className="w-5 h-5" />
//             </div>
//           </button>
//         ))}
//       </div>
//     </div>
//   );
// }
