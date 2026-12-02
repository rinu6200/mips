
// "use client";

// import React, { useState, useMemo } from "react";
// import { Search, SlidersHorizontal, ChevronDown, MoreVertical, AlertCircle } from "lucide-react";
// import { DataTable } from "../components/DataTable";

// export interface ProjectTicket {
//   id: string;
//   priority: 'High' | 'Medium' | 'Low';
//   subject: string;
//   status: string;
//   assignee: {
//     name: string;
//     avatar: string;
//     avatarColor: string;
//   };
// }

// const MOCK_PROJECT_TICKETS: ProjectTicket[] = [
//   { id: '1457', priority: 'High', subject: 'Integration error with peripheral bus', status: 'In Progress', assignee: { name: 'Me', avatar: 'MJ', avatarColor: 'bg-emerald-600' } },
//   { id: '1438', priority: 'Medium', subject: 'Encryption key generation issue', status: 'Awaiting Customer', assignee: { name: 'David Chen', avatar: 'DC', avatarColor: 'bg-pink-600' } },
//   { id: '1437', priority: 'Low', subject: 'Clarification on interface timing specs', status: 'Open', assignee: { name: 'Michael Wong', avatar: 'MW', avatarColor: 'bg-indigo-600' } },
// ];

// export function ProjectTicketsTab() {
//   const [searchQuery, setSearchQuery] = useState("");
//   const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "id", direction: "desc" });
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);

//   const filteredTickets = useMemo(() => {
//     let processed = [...MOCK_PROJECT_TICKETS];
//     if (searchQuery) {
//       const q = searchQuery.toLowerCase();
//       processed = processed.filter(t => t.subject.toLowerCase().includes(q) || t.id.includes(q));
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
//   }, [searchQuery, sortConfig]);

//   const PrioritySignal = ({ level }: { level: 'High' | 'Medium' | 'Low' }) => {
//     return (
//       <div className="flex gap-1">
//         {level === 'High' && (
//           <>
//             <div className="w-4 h-4 rounded-full bg-red-100 flex items-center justify-center"><AlertCircle className="w-3 h-3 text-red-500 fill-red-500" /></div>
//             <div className="w-4 h-4 rounded-full bg-red-100 flex items-center justify-center"><AlertCircle className="w-3 h-3 text-red-500 fill-red-500" /></div>
//             <div className="w-4 h-4 rounded-full bg-red-100 flex items-center justify-center"><AlertCircle className="w-3 h-3 text-red-500 fill-red-500" /></div>
//           </>
//         )}
//         {level === 'Medium' && (
//           <>
//             <div className="w-4 h-4 rounded-full bg-amber-100 flex items-center justify-center"><AlertCircle className="w-3 h-3 text-amber-500 fill-amber-500" /></div>
//             <div className="w-4 h-4 rounded-full bg-amber-100 flex items-center justify-center"><AlertCircle className="w-3 h-3 text-amber-500 fill-amber-500" /></div>
//             <div className="w-4 h-4 rounded-full bg-neutral-100 flex items-center justify-center" />
//           </>
//         )}
//         {level === 'Low' && (
//           <>
//             <div className="w-4 h-4 rounded-full bg-neutral-400 flex items-center justify-center"><AlertCircle className="w-3 h-3 text-white" /></div>
//             <div className="w-4 h-4 rounded-full bg-neutral-100 flex items-center justify-center" />
//             <div className="w-4 h-4 rounded-full bg-neutral-100 flex items-center justify-center" />
//           </>
//         )}
//       </div>
//     );
//   };

//   const columns = [
//     { label: "ID", key: "id", sortable: true, render: (t: any) => <span className="text-sm font-bold text-neutral-900">{t.id}</span> },
//     { label: "Priority", key: "priority", sortable: true, render: (t: any) => <PrioritySignal level={t.priority} /> },
//     { label: "Subject", key: "subject", sortable: true, render: (t: any) => <span className="text-sm font-medium text-neutral-900">{t.subject}</span> },
//     {
//       label: "Status", key: "status", sortable: true, render: (t: any) => (
//         <span className={`px-3 py-1 rounded-full text-[11px] font-bold shadow-sm ${t.status === 'In Progress' ? 'bg-purple-50 text-purple-700 ring-1 ring-purple-100' :
//           t.status === 'Awaiting Customer' ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-100' :
//             'bg-blue-50 text-blue-700 ring-1 ring-blue-100'
//           }`}>
//           {t.status}
//         </span>
//       )
//     },
//     {
//       label: "Assignee", key: "assignee", sortable: true, render: (t: any) => (
//         <div className="flex items-center gap-2">
//           <div className={`w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-white shadow-sm ${t.assignee.avatarColor}`}>
//             {t.assignee.avatar}
//           </div>
//           <span className="text-sm font-bold text-neutral-900">{t.assignee.name === 'Me' ? 'Me' : t.assignee.name}</span>
//         </div>
//       )
//     },
//     { label: "", key: "actions", render: () => <button className="p-1 hover:bg-neutral-100 rounded transition-colors"><MoreVertical className="w-4 h-4 text-neutral-400" /></button> }
//   ];

//   return (
//     <div className="space-y-6 mt-6">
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

//         <FilterSelect label="Status" options={["Open", "In Progress", "Awaiting Customer", "Resolved"]} />
//         <FilterSelect label="Priority" options={["High", "Medium", "Low"]} />
//         <FilterSelect label="Tags" options={["Technical", "Billing", "Feature Request"]} />

//         <button className="flex items-center justify-center p-2 border border-border rounded-lg bg-card hover:bg-muted shadow-sm transition-colors">
//           <SlidersHorizontal className="w-4 h-4 text-neutral-600" />
//         </button>

//         <div className="flex-1" />

//         <button className="flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-sm font-bold bg-card hover:bg-muted transition-all shadow-sm">
//           <span>Create new ticket</span>
//         </button>
//       </div>

//       <div className="bg-card rounded-xl border border-border overflow-hidden shadow-sm">
//         <DataTable
//           data={filteredTickets}
//           columns={columns}
//           selectedIds={selectedIds}
//           onSelectRow={(id) => setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//           onSelectAll={() => setSelectedIds(prev => prev.length === filteredTickets.length ? [] : filteredTickets.map(t => t.id))}
//           onSort={(key) => setSortConfig(prev => prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" })}
//           sortConfig={sortConfig}
//           actions={null}
//         />
//         <div className="p-4 border-t border-border">
//           <p className="text-xs text-neutral-500 font-medium">{filteredTickets.length > 0 ? `1–${filteredTickets.length} of ${filteredTickets.length} items` : 'No items found'}</p>
//         </div>
//       </div>
//     </div>
//   );
// }

// function FilterSelect({ label, options }: { label: string; options: string[] }) {
//   return (
//     <div className="relative group">
//       <select className="appearance-none pl-4 pr-10 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm bg-card cursor-pointer font-bold text-neutral-900 shadow-sm transition-all whitespace-nowrap">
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
