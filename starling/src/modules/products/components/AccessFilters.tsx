// "use client";

// import React from "react";
// import { Search, ChevronDown } from "lucide-react";

// interface AccessFiltersProps {
//   searchQuery: string;
//   setSearchQuery: (query: string) => void;
//   selectedProjectFilter: string;
//   setSelectedProjectFilter: (project: string) => void;
//   selectedCustomerFilter: string;
//   setSelectedCustomerFilter: (customer: string) => void;
// }

// export function AccessFilters({
//   searchQuery,
//   setSearchQuery,
//   selectedProjectFilter,
//   setSelectedProjectFilter,
//   selectedCustomerFilter,
//   setSelectedCustomerFilter,
// }: AccessFiltersProps) {
//   return (
//     <div className="flex flex-col sm:flex-row gap-4 mb-6">
//       <div className="relative flex-1 max-w-xs">
//         <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
//         <input
//           type="text"
//           placeholder="Search projects, customer..."
//           value={searchQuery}
//           onChange={(e) => setSearchQuery(e.target.value)}
//           className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card"
//         />
//       </div>
//       <div className="flex flex-row gap-4">
//         <div className="relative">
//           <select
//             value={selectedProjectFilter}
//             onChange={(e) => setSelectedProjectFilter(e.target.value)}
//             className="appearance-none pl-4 pr-10 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card cursor-pointer font-medium text-neutral-900 min-w-[120px]"
//           >
//             <option value="All">Project</option>
//             <option value="Quantum Devices">Quantum Devices</option>
//             <option value="NexGen Solutions">NexGen Solutions</option>
//             <option value="Acme Electronics">Acme Electronics</option>
//             <option value="TechSys Inc.">TechSys Inc.</option>
//           </select>
//           <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none" />
//         </div>
//         <div className="relative">
//           <select
//             value={selectedCustomerFilter}
//             onChange={(e) => setSelectedCustomerFilter(e.target.value)}
//             className="appearance-none pl-4 pr-10 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card cursor-pointer font-medium text-neutral-900 min-w-[120px]"
//           >
//             <option value="All">Customer</option>
//             <option value="Quantum Devices">Quantum Devices</option>
//             <option value="NexGen Solutions">NexGen Solutions</option>
//             <option value="Acme Electronics">Acme Electronics</option>
//             <option value="TechSys Inc.">TechSys Inc.</option>
//             <option value="Vertex Systems">Vertex Systems</option>
//           </select>
//           <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none" />
//         </div>
//       </div>
//     </div>
//   );
// }
