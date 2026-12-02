// "use client";

// import React from "react";
// import { ChevronDown, ChevronUp } from "lucide-react";
// import { Product } from "../mockData";
// import { ProductRowMenu } from "./ProductRowMenu";

// interface ProductsTableProps {
//   products: Product[];
//   selectedIds: string[];
//   onSelectRow: (id: string) => void;
//   onSelectAll: () => void;
//   onManage: (id: string) => void;
//   sortConfig: { key: keyof Product; direction: "asc" | "desc" } | null;
//   onSort: (key: keyof Product) => void;
// }

// export function ProductsTable({
//   products,
//   selectedIds,
//   onSelectRow,
//   onSelectAll,
//   onManage,
//   sortConfig,
//   onSort,
// }: ProductsTableProps) {
//   const isAllSelected = products.length > 0 && selectedIds.length === products.length;

//   const getSortIcon = (key: keyof Product) => {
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
//               <th className="p-4 w-12">
//                 <div className="relative flex items-center">
//                   <input
//                     type="checkbox"
//                     checked={isAllSelected}
//                     onChange={onSelectAll}
//                     className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-border transition-all checked:bg-brand-primary checked:border-brand-primary focus:ring-2 focus:ring-brand-primary"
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
//                 { label: "Status", key: "status" },
//                 { label: "Creation Date", key: "creationDate" },
//               ].map((col) => (
//                 <th
//                   key={col.key}
//                   onClick={() => onSort(col.key as keyof Product)}
//                   className="p-4 text-xs font-bold text-neutral-900 uppercase tracking-widest cursor-pointer group"
//                 >
//                   <div className="flex items-center gap-1.5 hover:text-neutral-600 transition-colors">
//                     {col.label}
//                     {getSortIcon(col.key as keyof Product)}
//                   </div>
//                 </th>
//               ))}
//               <th className="p-4"></th>
//             </tr>
//           </thead>
//           <tbody className="divide-y divide-gray-50">
//             {products.map((product) => {
//               const isSelected = selectedIds.includes(product.id);
//               return (
//                 <tr
//                   key={product.id}
//                   className={`group transition-all hover:bg-background ${isSelected ? "bg-brand-primary/5" : ""
//                     }`}
//                 >
//                   <td className="p-4">
//                     <div className="relative flex items-center">
//                       <input
//                         type="checkbox"
//                         checked={isSelected}
//                         onChange={() => onSelectRow(product.id)}
//                         className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-border transition-all checked:bg-brand-primary checked:border-brand-primary focus:ring-2 focus:ring-brand-primary"
//                       />
//                       <svg className="absolute h-2.5 w-2.5 text-white opacity-0 peer-checked:opacity-100 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
//                         <polyline points="20 6 9 17 4 12" />
//                       </svg>
//                     </div>
//                   </td>
//                   <td className="p-4 text-sm font-medium text-neutral-600">
//                     {product.id}
//                   </td>
//                   <td className="p-4 text-sm font-bold text-neutral-900">
//                     {product.name}
//                   </td>
//                   <td className="p-4 text-sm font-medium text-neutral-500">
//                     {product.version}
//                   </td>
//                   <td className="p-4">
//                     <span
//                       className={`inline-flex px-3 py-1 rounded-full text-[11px] font-bold shadow-sm ${product.status === "Published"
//                         ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100"
//                         : "bg-purple-50 text-purple-700 ring-1 ring-purple-100"
//                         }`}
//                     >
//                       {product.status}
//                     </span>
//                   </td>
//                   <td className="p-4 text-sm font-semibold text-neutral-600">
//                     {product.creationDate}
//                   </td>
//                   <td className="p-4">
//                     <div className="flex justify-end pr-2 opacity-50 group-hover:opacity-100 transition-opacity">
//                       <ProductRowMenu onManage={() => onManage(product.id)} />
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
