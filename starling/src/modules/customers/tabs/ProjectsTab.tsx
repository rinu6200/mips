
// "use client";

// import React, { useState, useMemo } from "react";
// import { useParams, useRouter } from "next/navigation";
// import { Search, SlidersHorizontal, ChevronDown } from "lucide-react";
// import { DataTable } from "../components/DataTable";
// import { getProjects } from "../projectStore";

// export function ProjectsTab() {
//   const { customerId } = useParams();
//   const router = useRouter();

//   // State for search, filter, sort, pagination
//   const [searchQuery, setSearchQuery] = useState("");
//   const [statusFilter, setStatusFilter] = useState("");
//   const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "name", direction: "asc" });
//   const [currentPage, setCurrentPage] = useState(1);
//   const [itemsPerPage, setItemsPerPage] = useState(10);
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);

//   // Filtering Logic
//   const filteredProjects = useMemo(() => {
//     // Pull from store (includes newly created projects)
//     const storeProjects = getProjects();

//     // Aligning mock data with image names if necessary (manual override for demo quality)
//     const displayProjects = storeProjects.length > 0 ? storeProjects : [
//       { id: '1', name: 'AI Edge Accelerator Trials', description: 'Testing chip-level AI inference modules in embedded systems', users: 14, activeTickets: 4, status: 'Active' },
//       { id: '2', name: 'Autonomous Lab Infrastructure Stack', description: 'Coordinating sensor-rich, chip-driven automation labs on campus', users: 10, activeTickets: 2, status: 'Active' },
//     ];

//     let processed = [...displayProjects];

//     if (searchQuery) {
//       const query = searchQuery.toLowerCase();
//       processed = processed.filter(p =>
//         p.name.toLowerCase().includes(query) ||
//         p.description.toLowerCase().includes(query)
//       );
//     }

//     if (statusFilter) {
//       processed = processed.filter(p => p.status === statusFilter);
//     }

//     if (sortConfig) {
//       processed.sort((a, b) => {
//         const aVal = (a as any)[sortConfig.key] || "";
//         const bVal = (b as any)[sortConfig.key] || "";
//         if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
//         if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
//         return 0;
//       });
//     }

//     return processed;
//   }, [searchQuery, statusFilter, sortConfig]);

//   // Pagination Logic
//   const totalPages = Math.ceil(filteredProjects.length / itemsPerPage);
//   const paginatedProjects = useMemo(() => {
//     const start = (currentPage - 1) * itemsPerPage;
//     return filteredProjects.slice(start, start + itemsPerPage);
//   }, [filteredProjects, currentPage, itemsPerPage]);

//   const handleSelectRow = (id: string) => {
//     setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
//   };

//   const handleSelectAll = () => {
//     setSelectedIds(prev => prev.length === paginatedProjects.length ? [] : paginatedProjects.map(u => u.id));
//   };

//   const handleSort = (key: string) => {
//     setSortConfig(prev => {
//       if (prev?.key === key) {
//         return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
//       }
//       return { key, direction: "asc" };
//     });
//   };

//   const columns = [
//     {
//       label: "Name",
//       key: "name",
//       sortable: true,
//       render: (p: any) => (
//         <div className="flex items-center gap-2">
//           <span className="text-sm font-bold text-neutral-900">{p.name}</span>
//           {p.isNew && (
//             <span className="bg-brand-primary/10 text-brand-primary text-[10px] font-bold px-2 py-0.5 rounded-full ring-1 ring-pink-200">
//               New
//             </span>
//           )}
//         </div>
//       )
//     },
//     {
//       label: "Description",
//       key: "description",
//       sortable: true,
//       render: (p: any) => <span className="text-sm font-medium text-neutral-500 leading-relaxed truncate max-w-xs block">{p.description}</span>
//     },
//     {
//       label: "No. of Users",
//       key: "users",
//       sortable: true,
//       render: (p: any) => <span className="text-sm font-medium text-neutral-900 block text-center w-full">{p.users}</span>
//     },
//     {
//       label: "No. of Active Tickets",
//       key: "activeTickets",
//       sortable: true,
//       render: (p: any) => <span className="text-sm font-medium text-neutral-900 block text-center w-full">{p.activeTickets}</span>
//     },
//     {
//       label: "Status",
//       key: "status",
//       sortable: true,
//       render: (p: any) => (
//         <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">
//           {p.status}
//         </span>
//       )
//     },
//   ];

//   return (
//     <div className="space-y-6">
//       <div className="flex flex-col md:flex-row gap-4 mb-6">
//         <div className="relative flex-1 max-w-xs group shadow-sm">
//           <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 group-focus-within:text-brand-primary transition-colors" />
//           <input
//             type="text"
//             placeholder="Search projects"
//             value={searchQuery}
//             onChange={(e) => setSearchQuery(e.target.value)}
//             className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card"
//           />
//         </div>

//         <FilterSelect label="Status" options={["Active", "Archived"]} />
//         <FilterSelect label="Active Users" options={["0-10", "11-20", "20+"]} />
//         <FilterSelect label="Active Tickets" options={["None", "1-5", "5+"]} />

//         <button className="flex items-center justify-center p-2 border border-border rounded-lg bg-card hover:bg-muted shadow-sm transition-colors">
//           <SlidersHorizontal className="w-4 h-4 text-neutral-600" />
//         </button>
//       </div>

//       <DataTable
//         data={paginatedProjects}
//         columns={columns}
//         selectedIds={selectedIds}
//         onSelectRow={handleSelectRow}
//         onSelectAll={handleSelectAll}
//         onSort={handleSort}
//         sortConfig={sortConfig}
//         onRowClick={(p) => router.push(`/customers/${customerId}/projects/${p.id}`)}
//         pagination={{
//           currentPage,
//           totalPages,
//           totalItems: filteredProjects.length,
//           itemsPerPage,
//           setPage: setCurrentPage,
//           setItemsPerPage: (val) => {
//             setItemsPerPage(val);
//             setCurrentPage(1);
//           }
//         }}
//         actions={null}
//       />
//     </div>
//   );
// }

// function FilterSelect({ label, options }: { label: string; options: string[] }) {
//   return (
//     <div className="relative group">
//       <select className="appearance-none pl-4 pr-10 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card cursor-pointer font-bold text-neutral-900 shadow-sm transition-all">
//         <option value="">{label}</option>
//         {options.map((opt) => (
//           <option key={opt} value={opt}>
//             {opt}
//           </option>
//         ))}
//       </select>
//       <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none group-focus-within:text-brand-primary transition-colors" />
//     </div>
//   );
// }
