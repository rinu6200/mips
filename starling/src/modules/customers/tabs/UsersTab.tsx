
// "use client";

// import React, { useState, useMemo } from "react";
// import { useRouter, useParams } from "next/navigation";
// import { Search, SlidersHorizontal, ChevronDown, MoreVertical } from "lucide-react";
// import { MOCK_USERS, CustomerUser } from "../mockData";
// import { DataTable } from "../components/DataTable";

// export function UsersTab() {
//   const router = useRouter();
//   const { customerId } = useParams();

//   // State for search, filter, sort, pagination
//   const [searchQuery, setSearchQuery] = useState("");
//   const [statusFilter, setStatusFilter] = useState("");
//   const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "username", direction: "asc" });
//   const [currentPage, setCurrentPage] = useState(1);
//   const [itemsPerPage, setItemsPerPage] = useState(20);
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);

//   // Filtering Logic
//   const filteredUsers = useMemo(() => {
//     let result = [...MOCK_USERS];

//     if (searchQuery) {
//       const query = searchQuery.toLowerCase();
//       result = result.filter(u =>
//         u.name.toLowerCase().includes(query) ||
//         u.username.toLowerCase().includes(query)
//       );
//     }

//     if (statusFilter) {
//       result = result.filter(u => u.status === statusFilter);
//     }

//     if (sortConfig) {
//       result.sort((a, b) => {
//         const aVal = a[sortConfig.key as keyof CustomerUser] || "";
//         const bVal = b[sortConfig.key as keyof CustomerUser] || "";
//         if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
//         if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
//         return 0;
//       });
//     }

//     return result;
//   }, [searchQuery, statusFilter, sortConfig]);

//   // Pagination Logic
//   const totalPages = Math.ceil(filteredUsers.length / itemsPerPage);
//   const paginatedUsers = useMemo(() => {
//     const start = (currentPage - 1) * itemsPerPage;
//     return filteredUsers.slice(start, start + itemsPerPage);
//   }, [filteredUsers, currentPage, itemsPerPage]);

//   const handleSelectRow = (id: string) => {
//     setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
//   };

//   const handleSelectAll = () => {
//     setSelectedIds(prev => prev.length === paginatedUsers.length ? [] : paginatedUsers.map(u => u.id));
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
//       label: "Username / Email",
//       key: "username",
//       sortable: true,
//       render: (user: CustomerUser) => (
//         <span className="text-sm font-medium text-neutral-600">{user.username}</span>
//       )
//     },
//     {
//       label: "Name",
//       key: "name",
//       sortable: true,
//       render: (user: CustomerUser) => (
//         <div className="flex items-center gap-3">
//           <div className={`w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0 ${user.avatar === 'NB' ? 'bg-[#1E4D40]' :
//             user.avatar === 'JB' ? 'bg-[#9D174D]' :
//               user.avatar === 'FB' ? 'bg-[#3730A3]' :
//                 user.avatar === 'SB' ? 'bg-[#4338CA]' :
//                   user.avatar === 'TE' ? 'bg-[#78350F]' :
//                     user.avatar === 'EF' ? 'bg-[#065F46]' :
//                       'bg-[#134E4A]'
//             }`}>
//             {user.avatar}
//           </div>
//           <span className="text-sm font-bold text-neutral-900">{user.name}</span>
//         </div>
//       )
//     },
//     { label: "Last Engaged", key: "lastEngaged", sortable: true },
//     { label: "Role", key: "role", sortable: true },
//     {
//       label: "Status",
//       key: "status",
//       sortable: true,
//       render: (user: CustomerUser) => (
//         <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">
//           {user.status}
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
//             placeholder="Search users"
//             value={searchQuery}
//             onChange={(e) => setSearchQuery(e.target.value)}
//             className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card"
//           />
//         </div>

//         <FilterSelect
//           label="Status"
//           value={statusFilter}
//           onChange={setStatusFilter}
//           options={["Active", "Inactive"]}
//         />
//         <FilterSelect label="Associated Projects" options={["Aachen.1", "Aachen.2"]} />

//         <button className="flex items-center justify-center p-2 border border-border rounded-lg bg-card hover:bg-muted shadow-sm">
//           <SlidersHorizontal className="w-4 h-4 text-neutral-600" />
//         </button>
//       </div>

//       <DataTable
//         data={paginatedUsers}
//         columns={columns}
//         selectedIds={selectedIds}
//         onSelectRow={handleSelectRow}
//         onSelectAll={handleSelectAll}
//         onRowClick={(user) => router.push(`/customers/${customerId}/users/${user.id}`)}
//         onSort={handleSort}
//         sortConfig={sortConfig}
//         pagination={{
//           currentPage,
//           totalPages,
//           totalItems: filteredUsers.length,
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

// function FilterSelect({ label, value, onChange, options }: { label: string; value?: string; onChange?: (val: string) => void; options: string[] }) {
//   return (
//     <div className="relative group">
//       <select
//         value={value}
//         onChange={(e) => onChange?.(e.target.value)}
//         className="appearance-none pl-4 pr-10 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card cursor-pointer font-bold text-neutral-900 shadow-sm"
//       >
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
