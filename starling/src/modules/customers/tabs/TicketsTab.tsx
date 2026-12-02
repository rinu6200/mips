
// "use client";

// import React, { useState, useMemo } from "react";
// import { Search, SlidersHorizontal, ChevronDown, MoreVertical } from "lucide-react";
// import { MOCK_TICKETS, Ticket } from "../mockData";
// import { DataTable } from "../components/DataTable";

// export function TicketsTab() {
//   const [searchQuery, setSearchQuery] = useState("");
//   const [statusFilter, setStatusFilter] = useState("");
//   const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "id", direction: "desc" });
//   const [currentPage, setCurrentPage] = useState(1);
//   const [itemsPerPage, setItemsPerPage] = useState(10);
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);

//   // Sample data to match the image precisely
//   const displayTickets = useMemo(() => {
//     const tickets = [
//       { id: '1457', priority: 'Urgent', subject: 'Integration error with peripheral bus', project: 'Quantum-Resilient Logic Design', status: 'In Progress', assignee: { name: 'Me', avatar: 'MJ' } },
//       { id: '1456', priority: 'High', subject: 'Documentation discrepancy in pin diagram', project: 'Low-Power SoC Optimization Suite', status: 'Open', assignee: { name: 'Unassigned', avatar: '' } },
//       { id: '1452', priority: 'Normal', subject: 'Sample code compilation failure', project: 'High-Speed Bus Arbitration Simulator', status: 'Awaiting Customer', assignee: { name: 'David Chen', avatar: 'DC' } },
//       { id: '1449', priority: 'High', subject: 'Cache performance below specifications', project: 'Quantum-Resilient Logic Design', status: 'Resolved', assignee: { name: 'Michael Wong', avatar: 'MW' } },
//       { id: '1445', priority: 'Normal', subject: 'Power consumption exceeds stated values', project: 'Quantum-Resilient Logic Design', status: 'In Progress', assignee: { name: 'Me', avatar: 'MJ' } },
//       { id: '1444', priority: 'High', subject: 'API incompatibility with legacy system', project: 'Cryptographic Accelerator Implementation', status: 'Open', assignee: { name: 'Robert Lee', avatar: 'RL' } },
//       { id: '1442', priority: 'Normal', subject: 'Missing reference design in package', project: 'Autonomous Lab Infrastructure Stack', status: 'Resolved', assignee: { name: 'Emily Chen', avatar: 'EC' } }
//     ];

//     let processed = [...tickets] as any[];

//     if (searchQuery) {
//       const query = searchQuery.toLowerCase();
//       processed = processed.filter(t =>
//         t.subject.toLowerCase().includes(query) ||
//         t.project.toLowerCase().includes(query) ||
//         t.id.toLowerCase().includes(query)
//       );
//     }

//     if (statusFilter) {
//       processed = processed.filter(t => t.status === statusFilter);
//     }

//     if (sortConfig) {
//       processed.sort((a, b) => {
//         const aVal = a[sortConfig.key] || "";
//         const bVal = b[sortConfig.key] || "";
//         if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
//         if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
//         return 0;
//       });
//     }

//     return processed;
//   }, [searchQuery, statusFilter, sortConfig]);

//   const handleSelectRow = (id: string) => {
//     setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
//   };

//   const handleSelectAll = () => {
//     setSelectedIds(prev => prev.length === displayTickets.length ? [] : displayTickets.map(u => u.id));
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
//     { label: "ID", key: "id", sortable: true },
//     {
//       label: "Priority",
//       key: "priority",
//       sortable: true,
//       render: (t: any) => {
//         const priority = t.priority;
//         return (
//           <div className="flex items-center gap-1">
//             {priority === 'Urgent' ? (
//               <>
//                 <PriorityIcon color="bg-red-400" />
//                 <PriorityIcon color="bg-red-400" />
//                 <PriorityIcon color="bg-red-400" />
//               </>
//             ) : priority === 'High' ? (
//               <>
//                 <PriorityIcon color="bg-yellow-400" />
//                 <PriorityIcon color="bg-yellow-400" />
//                 <PriorityIcon color="bg-neutral-200" isDot />
//               </>
//             ) : (
//               <>
//                 <PriorityIcon color="bg-neutral-400" />
//                 <PriorityIcon color="bg-neutral-200" isDot />
//                 <PriorityIcon color="bg-neutral-200" isDot />
//               </>
//             )}
//           </div>
//         );
//       }
//     },
//     {
//       label: "Subject",
//       key: "subject",
//       sortable: true,
//       render: (t: any) => <span className="text-sm font-medium text-neutral-900">{t.subject}</span>
//     },
//     {
//       label: "Project",
//       key: "project",
//       sortable: true,
//       render: (t: any) => <span className="text-sm font-bold text-neutral-900">{t.project}</span>
//     },
//     {
//       label: "Status",
//       key: "status",
//       sortable: true,
//       render: (t: any) => (
//         <span className={`px-3 py-1 rounded-full text-[11px] font-bold shadow-sm ${t.status === 'In Progress' ? 'bg-purple-50 text-purple-700 ring-1 ring-purple-100' :
//           t.status === 'Open' ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-100' :
//             t.status === 'Resolved' ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100' :
//               'bg-yellow-50 text-yellow-700 ring-1 ring-yellow-100'
//           }`}>
//           {t.status}
//         </span>
//       )
//     },
//     {
//       label: "Assignee",
//       key: "assignee",
//       sortable: true,
//       render: (t: any) => (
//         <div className="flex items-center gap-2">
//           <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 ${t.assignee.name === 'Me' ? 'bg-[#1E4D40]' :
//             t.assignee.name === 'Unassigned' ? 'bg-neutral-100 text-neutral-500' :
//               t.assignee.avatar === 'DC' ? 'bg-[#9D174D]' :
//                 t.assignee.avatar === 'MW' ? 'bg-[#3730A3]' :
//                   t.assignee.avatar === 'RL' ? 'bg-[#78350F]' :
//                     'bg-[#4338CA]'
//             }`}>
//             {t.assignee.name === 'Unassigned' ? '+' : t.assignee.avatar || t.assignee.name.charAt(0)}
//           </div>
//           <span className="text-sm font-medium text-neutral-900">{t.assignee.name}</span>
//         </div>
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

//         <FilterSelect label="Status" value={statusFilter} onChange={setStatusFilter} options={["In Progress", "Open", "Awaiting Customer", "Resolved"]} />
//         <FilterSelect label="Active Users" options={["0-10", "11-20"]} />
//         <FilterSelect label="Active Tickets" options={["None", "1-5"]} />

//         <button className="flex items-center justify-center p-2 border border-border rounded-lg bg-card hover:bg-muted shadow-sm transition-colors">
//           <SlidersHorizontal className="w-4 h-4 text-neutral-600" />
//         </button>
//       </div>

//       <DataTable
//         data={displayTickets}
//         columns={columns}
//         selectedIds={selectedIds}
//         onSelectRow={handleSelectRow}
//         onSelectAll={handleSelectAll}
//         onSort={handleSort}
//         sortConfig={sortConfig}
//         pagination={{
//           currentPage,
//           totalPages: 3,
//           totalItems: 30,
//           itemsPerPage,
//           setPage: setCurrentPage,
//           setItemsPerPage: (val) => {
//             setItemsPerPage(val);
//             setCurrentPage(1);
//           }
//         }}
//       />
//     </div>
//   );
// }

// function PriorityIcon({ color, isDot }: { color: string; isDot?: boolean }) {
//   return (
//     <div className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] text-white font-bold shrink-0 ${color}`}>
//       {!isDot && '!'}
//     </div>
//   );
// }

// function FilterSelect({ label, value, onChange, options }: { label: string; value?: string; onChange?: (val: string) => void; options: string[] }) {
//   return (
//     <div className="relative group">
//       <select
//         value={value}
//         onChange={(e) => onChange?.(e.target.value)}
//         className="appearance-none pl-4 pr-10 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card cursor-pointer font-bold text-neutral-900 shadow-sm transition-all"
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
