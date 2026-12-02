// "use client";

// import React, { useState, useMemo } from "react";
// import { useRouter } from "next/navigation";
// import { DashboardLayout } from "@/components/layout/DashboardLayout";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { PageContent } from "@/components/layout/PageContent";
// import { ChevronDown, Search, SlidersHorizontal } from "lucide-react";
// import { DataTable } from "@/modules/customers/components/DataTable";
// import { isCustomerUpdated } from "@/modules/customers/projectStore";

// // Mock data to match the image exactly
// const MOCK_CUSTOMERS_LIST = [
//   { id: 'aachen-university', name: 'Aachen University', projects: 14, activeTickets: 2, status: 'Active' },
//   { id: 'accela-microsystems', name: 'Accela Microsystems', projects: 2, activeTickets: 1, status: 'Active' },
//   { id: 'accelerated-networks', name: 'Accelerated Networks', projects: 5, activeTickets: 3, status: 'Active' },
//   { id: 'accent-s-a', name: 'Accent S A', projects: 4, activeTickets: 0, status: 'Active' },
//   { id: 'actel-corporation', name: 'Actel Corporation', projects: 1, activeTickets: 0, status: 'Active' },
//   { id: 'actions-microelectronics', name: 'Actions Microelectronics Co. Ltd.', projects: 6, activeTickets: 2, status: 'Active' },
//   { id: 'acute-communications', name: 'Acute Communications Corporation', projects: 2, activeTickets: 0, status: 'Active' },
//   { id: 'adaptec-inc', name: 'Adaptec Inc.', projects: 2, activeTickets: 2, status: 'Active' },
// ];

// export default function CustomersPageClient() {
//   const router = useRouter();

//   const [searchQuery, setSearchQuery] = useState("");
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);
//   const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "name", direction: "asc" });
//   const [currentPage, setCurrentPage] = useState(1);
//   const [itemsPerPage, setItemsPerPage] = useState(10);

//   // Sorting and Filtering
//   const filteredCustomers = useMemo(() => {
//     let result = [...MOCK_CUSTOMERS_LIST];

//     if (searchQuery) {
//       const query = searchQuery.toLowerCase();
//       result = result.filter(c => c.name.toLowerCase().includes(query));
//     }

//     if (sortConfig) {
//       result.sort((a, b) => {
//         const aVal = (a as any)[sortConfig.key] || "";
//         const bVal = (b as any)[sortConfig.key] || "";
//         if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
//         if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
//         return 0;
//       });
//     }

//     return result;
//   }, [searchQuery, sortConfig]);

//   const paginatedCustomers = useMemo(() => {
//     const start = (currentPage - 1) * itemsPerPage;
//     return filteredCustomers.slice(start, start + itemsPerPage);
//   }, [filteredCustomers, currentPage, itemsPerPage]);

//   const handleSelectRow = (id: string) => {
//     setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
//   };

//   const handleSelectAll = () => {
//     setSelectedIds(prev => prev.length === paginatedCustomers.length ? [] : paginatedCustomers.map(u => u.id));
//   };

//   const handleSort = (key: string) => {
//     setSortConfig(prev => prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" });
//   };

//   const columns = [
//     {
//       label: "Customer Name",
//       key: "name",
//       sortable: true,
//       render: (c: any) => (
//         <div className="flex items-center gap-2">
//           <span className="text-sm font-bold text-neutral-900">{c.name}</span>
//           {isCustomerUpdated(c.id) && (
//             <span className="bg-amber-100 text-amber-700 text-[10px] font-bold px-2 py-0.5 rounded-full ring-1 ring-amber-200">
//               Updated
//             </span>
//           )}
//         </div>
//       )
//     },
//     {
//       label: "No. of Projects",
//       key: "projects",
//       sortable: true,
//       render: (c: any) => <span className="text-sm font-medium text-neutral-900 block text-center w-full">{c.projects}</span>
//     },
//     {
//       label: "No of Active Tickets",
//       key: "activeTickets",
//       sortable: true,
//       render: (c: any) => <span className="text-sm font-medium text-neutral-900 block text-center w-full">{c.activeTickets}</span>
//     },
//     {
//       label: "Status",
//       key: "status",
//       sortable: true,
//       render: (c: any) => (
//         <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">
//           {c.status}
//         </span>
//       )
//     },
//   ];

//   return (
//     <DashboardLayout>
//       <PageHeader sticky={true} className="pt-4 md:pt-6 px-4 md:px-8">
//         <div className="flex flex-col md:flex-row justify-between items-start gap-4 md:gap-0 mb-6">
//           <h1 className="text-2xl font-bold text-neutral-900">Customers</h1>
//           <div className="flex items-center gap-3">
//             <button className="flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 hover:bg-muted transition-all shadow-sm">
//               <span>View Actions</span>
//               <ChevronDown className="w-4 h-4" />
//             </button>
//             <button className="flex items-center gap-2 bg-pink-600 hover:bg-pink-700 text-white px-5 py-2 rounded-lg font-bold text-sm transition-all shadow-sm active:scale-95">
//               <span>Create New Customer</span>
//             </button>
//           </div>
//         </div>
//       </PageHeader>

//       <PageContent className="px-4 sm:px-6 lg:px-8 py-8">
//         {/* Toolbar */}
//         <div className="flex flex-col md:flex-row gap-4 mb-6">
//           <div className="relative flex-1 max-w-xs group shadow-sm">
//             <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 group-focus-within:text-brand-primary transition-colors" />
//             <input
//               type="text"
//               placeholder="Search customers"
//               value={searchQuery}
//               onChange={(e) => setSearchQuery(e.target.value)}
//               className="w-full bg-card border border-border rounded-lg py-2 pl-10 pr-4 text-sm focus:ring-2 focus:ring-pink-500 focus:border-transparent outline-none transition-all"
//             />
//           </div>

//           <FilterSelect label="Status" options={["Active", "Archived"]} />
//           <FilterSelect label="Open Tickets" options={["None", "1-5", "5+"]} />
//           <FilterSelect label="Last Active Login" options={["Today", "This Week", "This Month"]} />
//           <FilterSelect label="Geography" options={["EMEA", "APAC", "Americas"]} />

//           <button className="flex items-center justify-center p-2 border border-border rounded-lg bg-card hover:bg-muted shadow-sm transition-colors">
//             <SlidersHorizontal className="w-4 h-4 text-neutral-600" />
//           </button>
//         </div>

//         <DataTable
//           data={paginatedCustomers}
//           columns={columns}
//           selectedIds={selectedIds}
//           onSelectRow={handleSelectRow}
//           onSelectAll={handleSelectAll}
//           onSort={handleSort}
//           sortConfig={sortConfig}
//           onRowClick={(c: any) => router.push(`/customers/${c.id}`)}
//           pagination={{
//             currentPage,
//             totalPages: 3,
//             totalItems: 30,
//             itemsPerPage,
//             setPage: setCurrentPage,
//             setItemsPerPage: (val: number) => {
//               setItemsPerPage(val);
//               setCurrentPage(1);
//             }
//           }}
//           actions={null}
//         />
//       </PageContent>
//     </DashboardLayout>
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
