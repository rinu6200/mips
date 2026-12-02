// "use client";

// import React from "react";
// import { Search, ChevronDown } from "lucide-react";

// interface ProductsToolbarProps {
//   searchQuery: string;
//   setSearchQuery: (query: string) => void;
//   selectedCatalog: string;
//   setSelectedCatalog: (catalog: string) => void;
// }

// export function ProductsToolbar({
//   searchQuery,
//   setSearchQuery,
//   selectedCatalog,
//   setSelectedCatalog,
// }: ProductsToolbarProps) {
//   return (
//     <div className="flex flex-col sm:flex-row gap-4 mb-6">
//       <div className="relative flex-1 max-w-xs">
//         <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
//         <input
//           type="text"
//           placeholder="Search products"
//           value={searchQuery}
//           onChange={(e) => setSearchQuery(e.target.value)}
//           className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent text-sm bg-card"
//         />
//       </div>
//       <div className="relative">
//         <select
//           value={selectedCatalog}
//           onChange={(e) => setSelectedCatalog(e.target.value)}
//           className="appearance-none pl-4 pr-10 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent text-sm bg-card cursor-pointer font-medium text-neutral-900"
//         >
//           <option value="IP Catalog">IP Catalog</option>
//           <option value="Software">Software</option>
//           <option value="Tools">Tools</option>
//         </select>
//         <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none" />
//       </div>
//     </div>
//   );
// }
