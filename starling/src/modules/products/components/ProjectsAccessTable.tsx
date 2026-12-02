// "use client";

// import React from "react";

// export interface ProjectAccess {
//   id: string;
//   projectName: string;
//   customerName: string;
//   hasAccess: boolean;
// }

// interface ProjectsAccessTableProps {
//   projects: ProjectAccess[];
//   selectedIds: string[];
//   onSelectRow: (id: string) => void;
//   onSelectAll: () => void;
//   onToggleAccess: (id: string) => void;

//   // Bulk Actions
//   onBulkTurnOn: () => void;
//   onBulkTurnOff: () => void;
// }

// export function ProjectsAccessTable({
//   projects,
//   selectedIds,
//   onSelectRow,
//   onSelectAll,
//   onToggleAccess,
//   onBulkTurnOn,
//   onBulkTurnOff
// }: ProjectsAccessTableProps) {
//   const isAllSelected = projects.length > 0 && selectedIds.length === projects.length;
//   const isIndeterminate = selectedIds.length > 0 && selectedIds.length < projects.length;
//   const hasSelection = selectedIds.length > 0;

//   return (
//     <div className="bg-card border border-border rounded-xl overflow-hidden mt-6 shadow-sm">
//       <div className="overflow-x-auto">
//         <table className="w-full text-left border-collapse">
//           {/* Custom Header replacing standard titles with a bulk action bar when items are selected,
//               or showing standard titles if no items selected (or showing the bulk selection bar consistently based on the UI screenshot which shows the bar spanning the whole head) */}
//           <thead className="bg-[#fbfcff] border-b border-border">
//             <tr>
//               <th className="p-4 w-12 border-r border-transparent">
//                 <div className="relative flex items-center justify-center">
//                   <div
//                     className={`w-4 h-4 border rounded cursor-pointer flex items-center justify-center transition-colors ${isAllSelected || isIndeterminate
//                       ? "bg-brand-primary border-brand-primary"
//                       : "bg-card border-border hover:border-brand-primary"
//                       }`}
//                     onClick={onSelectAll}
//                   >
//                     {isAllSelected && (
//                       <svg className="w-3 h-3 text-white" viewBox="0 0 14 14" fill="none">
//                         <path d="M3 7L6 10L11 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
//                       </svg>
//                     )}
//                     {isIndeterminate && !isAllSelected && (
//                       <div className="w-2 h-0.5 bg-card rounded-full"></div>
//                     )}
//                   </div>
//                 </div>
//               </th>
//               <th colSpan={3} className="p-4 py-3">
//                 <div className="flex items-center justify-between">
//                   {hasSelection ? (
//                     <div className="flex items-center gap-3">
//                       <span className="text-sm font-semibold text-neutral-900">{selectedIds.length} Selected</span>
//                       <button
//                         onClick={onSelectAll}
//                         className="text-brand-primary hover:opacity-90 text-sm font-semibold hover:underline"
//                       >
//                         Select All
//                       </button>
//                     </div>
//                   ) : (
//                     <span className="text-sm font-semibold text-neutral-500 italic">Select rows to apply bulk changes</span>
//                   )}

//                   <div className={`flex items-center gap-3 transition-opacity ${hasSelection ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
//                     <button
//                       onClick={onBulkTurnOff}
//                       className="px-4 py-1.5 border border-border rounded-lg text-sm font-semibold text-neutral-700 hover:bg-muted bg-card transition-colors"
//                     >
//                       Turn Off Access
//                     </button>
//                     <button
//                       onClick={onBulkTurnOn}
//                       className="px-4 py-1.5 border border-border rounded-lg text-sm font-semibold text-neutral-700 hover:bg-muted bg-card transition-colors"
//                     >
//                       Turn On Access
//                     </button>
//                   </div>
//                 </div>
//               </th>
//             </tr>
//           </thead>
//           <tbody className="divide-y divide-neutral-100">
//             {projects.map((project) => {
//               const isSelected = selectedIds.includes(project.id);

//               return (
//                 <tr
//                   key={project.id}
//                   className={`group transition-all hover:bg-background ${isSelected ? "bg-brand-primary/5" : ""}`}
//                 >
//                   <td className="p-4 w-12 text-center align-middle">
//                     <div className="relative flex items-center justify-center">
//                       <div
//                         className={`w-4 h-4 border rounded cursor-pointer flex items-center justify-center transition-colors ${isSelected
//                           ? "bg-brand-primary border-brand-primary text-white"
//                           : "bg-card border-border text-transparent peer-hover:border-brand-primary"
//                           }`}
//                         onClick={() => onSelectRow(project.id)}
//                       >
//                         <svg className="w-3 h-3" viewBox="0 0 14 14" fill="none">
//                           <path d="M3 7L6 10L11 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
//                         </svg>
//                       </div>
//                     </div>
//                   </td>
//                   <td className="p-4 text-sm font-medium text-neutral-700 w-[50%]">
//                     {project.projectName}
//                   </td>
//                   <td className="p-4 text-sm font-medium text-neutral-500 w-[30%]">
//                     {project.customerName}
//                   </td>
//                   <td className="p-4 w-[20%] text-right">
//                     <button
//                       type="button"
//                       onClick={() => onToggleAccess(project.id)}
//                       role="switch"
//                       aria-checked={project.hasAccess}
//                       className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-brand-primary focus:ring-offset-2 ${project.hasAccess ? "bg-brand-primary" : "bg-neutral-200"
//                         }`}
//                     >
//                       <span
//                         aria-hidden="true"
//                         className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-card shadow ring-0 transition duration-200 ease-in-out ${project.hasAccess ? "translate-x-5" : "translate-x-0"
//                           }`}
//                       />
//                     </button>
//                   </td>
//                 </tr>
//               );
//             })}

//             {projects.length === 0 && (
//               <tr>
//                 <td colSpan={4} className="p-8 text-center text-sm text-neutral-500">
//                   No projects found matching your criteria.
//                 </td>
//               </tr>
//             )}
//           </tbody>
//         </table>
//       </div>
//     </div>
//   );
// }
