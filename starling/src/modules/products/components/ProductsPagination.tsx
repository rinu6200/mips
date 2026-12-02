// "use client";

// import React from "react";
// import { ChevronLeft, ChevronRight, ChevronDown } from "lucide-react";

// interface ProductsPaginationProps {
//   currentPage: number;
//   totalPages: number;
//   totalItems: number;
//   itemsPerPage: number;
//   setPage: (page: number) => void;
//   setItemsPerPage: (count: number) => void;
// }

// export function ProductsPagination({
//   currentPage,
//   totalPages,
//   totalItems,
//   itemsPerPage,
//   setPage,
//   setItemsPerPage,
// }: ProductsPaginationProps) {
//   const startIdx = (currentPage - 1) * itemsPerPage + 1;
//   const endIdx = Math.min(currentPage * itemsPerPage, totalItems);

//   return (
//     <div className="flex flex-col sm:flex-row items-center justify-between mt-6 px-4 py-3 border-t border-border gap-4">
//       <div className="text-sm text-neutral-500 whitespace-nowrap">
//         {startIdx}–{endIdx} of {totalItems} items
//       </div>

//       <div className="flex items-center gap-2">
//         <button
//           onClick={() => setPage(Math.max(1, currentPage - 1))}
//           disabled={currentPage === 1}
//           className="p-2 text-neutral-600 hover:bg-neutral-100 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors border border-border"
//         >
//           <ChevronLeft className="w-4 h-4" />
//         </button>

//         {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
//           <button
//             key={page}
//             onClick={() => setPage(page)}
//             className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${currentPage === page
//               ? "bg-neutral-900 text-white shadow-md"
//               : "text-neutral-600 hover:bg-neutral-100 border border-transparent"
//               }`}
//           >
//             {page}
//           </button>
//         ))}

//         <button
//           onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
//           disabled={currentPage === totalPages}
//           className="p-2 text-neutral-600 hover:bg-neutral-100 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors border border-border"
//         >
//           <ChevronRight className="w-4 h-4" />
//         </button>
//       </div>

//       <div className="flex items-center gap-2 whitespace-nowrap">
//         <div className="relative">
//           <select
//             value={itemsPerPage}
//             onChange={(e) => setItemsPerPage(Number(e.target.value))}
//             className="appearance-none pl-4 pr-10 py-1.5 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card cursor-pointer font-medium text-neutral-900"
//           >
//             <option value={10}>10</option>
//             <option value={20}>20</option>
//             <option value={50}>50</option>
//           </select>
//           <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none" />
//         </div>
//         <span className="text-sm text-neutral-500">rows per page</span>
//       </div>
//     </div>
//   );
// }
