// "use client";

// import React from "react";
// import { ChevronDown, ChevronUp } from "lucide-react";

// export interface VersionItem {
//   id: string;
//   name: string;
//   badge?: "New Version" | "Current";
//   status: string;
//   creationDate: string;
//   version: string;
//   isLatest?: boolean;
// }

// interface VersionsTableProps {
//   versions: VersionItem[];
//   selectedIds: string[];
//   onSelectRow: (id: string) => void;
//   onSelectAll: () => void;
//   onManage: (id: string) => void;
//   sortConfig: { key: keyof VersionItem; direction: "asc" | "desc" } | null;
//   onSort: (key: keyof VersionItem) => void;
// }

// export function VersionsTable({
//   versions,
//   selectedIds,
//   onSelectRow,
//   onSelectAll,
//   onManage,
//   sortConfig,
//   onSort,
// }: VersionsTableProps) {
//   const isAllSelected = versions.length > 0 && selectedIds.length === versions.length;

//   const getSortIcon = (key: keyof VersionItem) => {
//     if (sortConfig?.key !== key) return <ChevronDown className="w-3.5 h-3.5 opacity-30" />;
//     return sortConfig.direction === "asc" ? (
//       <ChevronUp className="w-3.5 h-3.5 text-neutral-900" />
//     ) : (
//       <ChevronDown className="w-3.5 h-3.5 text-neutral-900" />
//     );
//   };

//   return (
//     <div className="bg-card border text-left border-border rounded-xl overflow-hidden mt-2">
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
//                     className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-border transition-all checked:bg-brand-primary checked:border-brand-primary"
//                   />
//                   <svg
//                     className="absolute h-2.5 w-2.5 text-white opacity-0 peer-checked:opacity-100 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
//                     xmlns="http://www.w3.org/2000/svg"
//                     viewBox="0 0 24 24"
//                     fill="none"
//                     stroke="currentColor"
//                     strokeWidth="4"
//                     strokeLinecap="round"
//                     strokeLinejoin="round"
//                   >
//                     <polyline points="20 6 9 17 4 12" />
//                   </svg>
//                 </div>
//               </th>
//               {[
//                 { label: "Name", key: "name" },
//                 { label: "Status", key: "status" },
//                 { label: "Creation Date", key: "creationDate" },
//                 { label: "Version", key: "version" },
//               ].map((col) => (
//                 <th
//                   key={col.key}
//                   onClick={() => onSort(col.key as keyof VersionItem)}
//                   className="p-4 text-xs font-bold text-neutral-900 uppercase tracking-widest cursor-pointer group"
//                 >
//                   <div className="flex items-center gap-1.5 hover:text-neutral-600 transition-colors">
//                     {col.label}
//                     {getSortIcon(col.key as keyof VersionItem)}
//                   </div>
//                 </th>
//               ))}
//               <th className="p-4 pr-6"></th>
//             </tr>
//           </thead>
//           <tbody className="divide-y divide-gray-50 bg-card">
//             {versions.map((version) => {
//               const isSelected = selectedIds.includes(version.id);
//               return (
//                 <tr
//                   key={version.id}
//                   className={`group transition-all hover:bg-background ${isSelected ? "bg-brand-primary/5" : ""
//                     }`}
//                 >
//                   <td className="p-4 text-center">
//                     <div className="relative flex items-center justify-center">
//                       <input
//                         type="checkbox"
//                         checked={isSelected}
//                         onChange={() => onSelectRow(version.id)}
//                         className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-border transition-all checked:bg-brand-primary checked:border-brand-primary"
//                       />
//                       <svg
//                         className="absolute h-2.5 w-2.5 text-white opacity-0 peer-checked:opacity-100 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
//                         xmlns="http://www.w3.org/2000/svg"
//                         viewBox="0 0 24 24"
//                         fill="none"
//                         stroke="currentColor"
//                         strokeWidth="4"
//                         strokeLinecap="round"
//                         strokeLinejoin="round"
//                       >
//                         <polyline points="20 6 9 17 4 12" />
//                       </svg>
//                     </div>
//                   </td>
//                   <td className="p-4">
//                     <div className="flex items-center gap-3">
//                       <span className="text-sm font-medium text-neutral-700">{version.name}</span>
//                       {version.badge === "New Version" && (
//                         <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-primary/10 text-brand-primary border border-brand-primary/20">
//                           New Version
//                         </span>
//                       )}
//                       {version.badge === "Current" && (
//                         <span className="inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-neutral-100 text-neutral-600 border border-border/60">
//                           Current
//                         </span>
//                       )}
//                     </div>
//                   </td>
//                   <td className="p-4">
//                     <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold shadow-sm bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
//                       {version.status}
//                     </span>
//                   </td>
//                   <td className="p-4 text-sm font-medium text-neutral-600">{version.creationDate}</td>
//                   <td className="p-4 text-sm font-medium text-neutral-600">
//                     {version.version}
//                     {version.isLatest && <span className="text-neutral-400 font-normal ml-1">(latest)</span>}
//                   </td>
//                   <td className="p-4 pr-6 text-right">
//                     <button
//                       onClick={() => onManage(version.id)}
//                       className="text-neutral-400 hover:text-neutral-600 p-1 opacity-50 group-hover:opacity-100 transition-opacity"
//                     >
//                       <svg
//                         width="16"
//                         height="16"
//                         viewBox="0 0 24 24"
//                         fill="none"
//                         stroke="currentColor"
//                         strokeWidth="2.5"
//                         strokeLinecap="round"
//                         strokeLinejoin="round"
//                       >
//                         <circle cx="12" cy="12" r="1"></circle>
//                         <circle cx="12" cy="5" r="1"></circle>
//                         <circle cx="12" cy="19" r="1"></circle>
//                       </svg>
//                     </button>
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
