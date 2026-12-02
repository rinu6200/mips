
// "use client";

// import React from "react";
// import { ChevronDown, ChevronUp, MoreVertical, ChevronLeft, ChevronRight, Search, SlidersHorizontal, Download } from "lucide-react";

// interface Column<T> {
//   label: string;
//   key: keyof T | string;
//   render?: (item: T) => React.ReactNode;
//   sortable?: boolean;
// }

// interface DataTableProps<T> {
//   data: T[];
//   columns: Column<T>[];
//   selectedIds?: string[];
//   onSelectRow?: (id: string) => void;
//   onSelectAll?: () => void;
//   onRowClick?: (item: T) => void;
//   onSort?: (key: string) => void;
//   sortConfig?: { key: string; direction: "asc" | "desc" } | null;
//   pagination?: {
//     currentPage: number;
//     totalPages: number;
//     totalItems: number;
//     itemsPerPage: number;
//     setPage?: (page: number) => void;
//     setItemsPerPage?: (count: number) => void;
//   };
//   actions?: ((item: T) => React.ReactNode) | null;
// }

// export function DataTable<T extends { id: string }>({
//   data,
//   columns,
//   selectedIds = [],
//   onSelectRow,
//   onSelectAll,
//   onRowClick,
//   onSort,
//   sortConfig,
//   pagination,
//   actions
// }: DataTableProps<T>) {
//   const isAllSelected = data.length > 0 && selectedIds.length === data.length;

//   const getSortIcon = (key: string) => {
//     if (sortConfig?.key !== key) return <ChevronDown className="w-3.5 h-3.5 opacity-30" />;
//     return sortConfig.direction === "asc" ? (
//       <ChevronUp className="w-3.5 h-3.5 text-neutral-900" />
//     ) : (
//       <ChevronDown className="w-3.5 h-3.5 text-neutral-900" />
//     );
//   };

//   return (
//     <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
//       <div className="overflow-x-auto">
//         <table className="w-full text-left border-collapse">
//           <thead className="bg-[#fbfafe] border-b border-border font-bold text-neutral-900 uppercase tracking-widest text-[11px]">
//             <tr>
//               {onSelectAll && (
//                 <th className="p-4 w-12">
//                   <div className="relative flex items-center">
//                     <input
//                       type="checkbox"
//                       checked={isAllSelected}
//                       onChange={onSelectAll}
//                       className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-border transition-all checked:bg-[#E91E63] checked:border-[#E91E63] focus:ring-2 focus:ring-pink-200"
//                     />
//                     <svg className="absolute h-2.5 w-2.5 text-white opacity-0 peer-checked:opacity-100 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
//                       <polyline points="20 6 9 17 4 12" />
//                     </svg>
//                   </div>
//                 </th>
//               )}
//               {columns.map((col, i) => (
//                 <th
//                   key={i}
//                   className={`p-4 ${col.sortable ? "cursor-pointer group" : ""}`}
//                   onClick={() => col.sortable && onSort?.(col.key as string)}
//                 >
//                   <div className="flex items-center gap-1.5 hover:text-neutral-600 transition-colors">
//                     {col.label}
//                     {col.sortable && getSortIcon(col.key as string)}
//                   </div>
//                 </th>
//               ))}
//               {actions !== null && <th className="p-4 w-10"></th>}
//             </tr>
//           </thead>
//           <tbody className="divide-y divide-gray-50">
//             {data.map((item) => {
//               const isSelected = selectedIds.includes(item.id);
//               return (
//                 <tr
//                   key={item.id}
//                   onClick={() => onRowClick?.(item)}
//                   className={`group transition-all hover:bg-background cursor-pointer ${isSelected ? "bg-[#E91E63]/5" : ""}`}
//                 >
//                   {onSelectRow && (
//                     <td className="p-4" onClick={(e) => e.stopPropagation()}>
//                       <div className="relative flex items-center">
//                         <input
//                           type="checkbox"
//                           checked={isSelected}
//                           onChange={() => onSelectRow(item.id)}
//                           className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-border transition-all checked:bg-[#E91E63] checked:border-[#E91E63] focus:ring-2 focus:ring-pink-200"
//                         />
//                         <svg className="absolute h-2.5 w-2.5 text-white opacity-0 peer-checked:opacity-100 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
//                           <polyline points="20 6 9 17 4 12" />
//                         </svg>
//                       </div>
//                     </td>
//                   )}
//                   {columns.map((col, j) => (
//                     <td key={j} className="p-4 text-sm font-medium">
//                       {col.render ? col.render(item) : (item[col.key as keyof T] as unknown as React.ReactNode)}
//                     </td>
//                   ))}
//                   {actions !== null && (
//                     <td className="p-4" onClick={(e) => e.stopPropagation()}>
//                       <div className="flex justify-end pr-2 opacity-50 group-hover:opacity-100 transition-opacity">
//                         {actions ? actions(item) : (
//                           <button className="p-1 hover:bg-neutral-100 rounded-lg">
//                             <MoreVertical className="w-5 h-5 text-neutral-400" />
//                           </button>
//                         )}
//                       </div>
//                     </td>
//                   )}
//                 </tr>
//               );
//             })}
//           </tbody>
//         </table>
//       </div>

//       {pagination && (
//         <div className="flex flex-col sm:flex-row items-center justify-between px-4 py-3 border-t border-border gap-4 bg-card/50">
//           <div className="text-sm text-neutral-500 whitespace-nowrap font-medium">
//             1–{Math.min(pagination.itemsPerPage, pagination.totalItems)} of {pagination.totalItems} items
//           </div>

//           <div className="flex items-center gap-2">
//             <button
//               onClick={() => pagination.setPage?.(Math.max(1, pagination.currentPage - 1))}
//               disabled={pagination.currentPage === 1}
//               className="p-2 text-neutral-600 hover:bg-neutral-100 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors border border-border"
//             >
//               <ChevronLeft className="w-4 h-4" />
//             </button>

//             {Array.from({ length: pagination.totalPages }, (_, i) => i + 1).map((page) => (
//               <button
//                 key={page}
//                 onClick={() => pagination.setPage?.(page)}
//                 className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${pagination.currentPage === page
//                   ? "bg-neutral-900 text-white shadow-md scale-105"
//                   : "text-neutral-600 hover:bg-neutral-100 border border-transparent"
//                   }`}
//               >
//                 {page}
//               </button>
//             ))}

//             <button
//               onClick={() => pagination.setPage?.(Math.min(pagination.totalPages, pagination.currentPage + 1))}
//               disabled={pagination.currentPage === pagination.totalPages}
//               className="p-2 text-neutral-600 hover:bg-neutral-100 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors border border-border"
//             >
//               <ChevronRight className="w-4 h-4" />
//             </button>
//           </div>

//           <div className="flex items-center gap-2 whitespace-nowrap">
//             <div className="relative group">
//               <select
//                 value={pagination.itemsPerPage}
//                 onChange={(e) => pagination.setItemsPerPage?.(Number(e.target.value))}
//                 className="appearance-none pl-4 pr-10 py-1.5 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-xs bg-card cursor-pointer font-bold text-neutral-900 shadow-sm"
//               >
//                 <option value={10}>10</option>
//                 <option value={20}>20</option>
//                 <option value={50}>50</option>
//               </select>
//               <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none group-focus-within:text-brand-primary transition-colors" />
//             </div>
//             <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-widest font-bold">rows per page</span>
//           </div>
//         </div>
//       )}
//     </div>
//   );
// }
