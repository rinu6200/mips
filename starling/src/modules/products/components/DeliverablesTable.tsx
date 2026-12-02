// "use client";

// import React from "react";
// import { ChevronDown, ChevronUp } from "lucide-react";
// import { Deliverable } from "../types/deliverable.types";
// import { DeliverableRowMenu } from "./DeliverableRowMenu";

// interface DeliverablesTableProps {
//   deliverables: Deliverable[];
//   selectedIds: string[];
//   onSelectRow: (id: string) => void;
//   onSelectAll: () => void;
//   onViewDetails: (id: string) => void;
//   sortConfig: { key: keyof Deliverable; direction: "asc" | "desc" } | null;
//   onSort: (key: keyof Deliverable) => void;
// }

// export function DeliverablesTable({
//   deliverables,
//   selectedIds,
//   onSelectRow,
//   onSelectAll,
//   onViewDetails,
//   sortConfig,
//   onSort
// }: DeliverablesTableProps) {
//   const isAllSelected = deliverables.length > 0 && selectedIds.length === deliverables.length;

//   const getSortIcon = (key: keyof Deliverable) => {
//     if (sortConfig?.key !== key) return <ChevronDown className="w-3.5 h-3.5 opacity-30" />;
//     return sortConfig.direction === "asc" ? (
//       <ChevronUp className="w-3.5 h-3.5 text-neutral-900" />
//     ) : (
//       <ChevronDown className="w-3.5 h-3.5 text-neutral-900" />
//     );
//   };

//   return (
//     <div className="bg-card border border-border rounded-xl overflow-hidden">
//       <div className="overflow-x-auto">
//         <table className="w-full text-left border-collapse">
//           <thead className="bg-[#fbfafe] border-b border-border">
//             <tr>
//               <th className="p-4 w-12 text-center">
//                 <div className="relative flex items-center justify-center">
//                   <input
//                     type="checkbox"
//                     checked={isAllSelected}
//                     onChange={onSelectAll}
//                     className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-border transition-all checked:bg-[#E91E63] checked:border-[#E91E63]"
//                   />
//                   <svg className="absolute h-2.5 w-2.5 text-white opacity-0 peer-checked:opacity-100 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
//                     <polyline points="20 6 9 17 4 12" />
//                   </svg>
//                 </div>
//               </th>
//               {[
//                 { label: "ID", key: "id" },
//                 { label: "Name", key: "name" },
//                 { label: "Version", key: "version" },
//                 { label: "Size", key: "size" },
//                 { label: "Status", key: "status" },
//                 { label: "Creation Date", key: "creationDate" },
//               ].map((col) => (
//                 <th
//                   key={col.key}
//                   className="p-4 text-xs font-bold text-neutral-900 uppercase tracking-widest cursor-pointer group"
//                   onClick={() => onSort(col.key as keyof Deliverable)}
//                 >
//                   <div className="flex items-center gap-1.5 hover:text-neutral-600 transition-colors">
//                     {col.label}
//                     {getSortIcon(col.key as keyof Deliverable)}
//                   </div>
//                 </th>
//               ))}
//               <th className="p-4"></th>
//             </tr>
//           </thead>
//           <tbody className="divide-y divide-gray-50">
//             {deliverables.map((item) => {
//               const isSelected = selectedIds.includes(item.id);
//               return (
//                 <tr key={item.id} className={`group hover:bg-background transition-all ${isSelected ? "bg-[#E91E63]/5" : ""}`}>
//                   <td className="p-4">
//                     <div className="relative flex items-center justify-center">
//                       <input
//                         type="checkbox"
//                         checked={isSelected}
//                         onChange={() => onSelectRow(item.id)}
//                         className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-border transition-all checked:bg-[#E91E63] checked:border-[#E91E63]"
//                       />
//                       <svg className="absolute h-2.5 w-2.5 text-white opacity-0 peer-checked:opacity-100 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
//                         <polyline points="20 6 9 17 4 12" />
//                       </svg>
//                     </div>
//                   </td>
//                   <td className="p-4 text-sm font-medium text-neutral-600">{item.id}</td>
//                   <td className="p-4 text-sm font-medium text-neutral-900 truncate max-w-[280px]">{item.name}</td>
//                   <td className="p-4 text-sm text-neutral-500">{item.version}</td>
//                   <td className="p-4 text-sm text-neutral-500">{item.size}</td>
//                   <td className="p-4">
//                     <span className={`inline-flex px-3 py-1 rounded-full text-xs font-bold ${item.status === 'Published' ? 'bg-emerald-50 text-emerald-700' : 'bg-purple-50 text-purple-700'
//                       }`}>
//                       {item.status}
//                     </span>
//                   </td>
//                   <td className="p-4 text-sm font-semibold text-neutral-600">{item.creationDate}</td>
//                   <td className="p-4">
//                     <div className="flex justify-end pr-2 opacity-50 group-hover:opacity-100 transition-opacity">
//                       <DeliverableRowMenu
//                         onViewDetails={() => onViewDetails(item.id)}
//                         onDownload={() => { }}
//                         onDelete={() => { }}
//                       />
//                     </div>
//                   </td>
//                 </tr>
//               );
//             })}
//           </tbody>
//         </table>
//       </div>
//     </div>
//   );
// }
