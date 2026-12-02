
// "use client";

// import React, { useState, useMemo } from "react";
// import { useParams, useRouter } from "next/navigation";
// import { DashboardLayout } from "@/components/layout/DashboardLayout";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { PageContent } from "@/components/layout/PageContent";
// import { MoreVertical, Search, SlidersHorizontal, ChevronLeft, ChevronRight, ChevronDown } from "lucide-react";
// import { Card } from "@/components/ui";
// import { MOCK_USERS, MOCK_PROJECTS, MOCK_LICENSES, MOCK_TICKETS } from "../mockData";
// import { DataTable } from "../components/DataTable";

// export default function UserDetailsPage() {
//     const { customerId, userId } = useParams();
//     const router = useRouter();

//     const user = MOCK_USERS.find(u => u.id === userId) || MOCK_USERS[0];

//     // Table States
//     const [projectSelected, setProjectSelected] = useState<string[]>([]);
//     const [projectSort, setProjectSort] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "name", direction: "asc" });

//     const [productSelected, setProductSelected] = useState<string[]>([]);
//     const [productSort, setProductSort] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "productId", direction: "asc" });

//     const [ticketSelected, setTicketSelected] = useState<string[]>([]);
//     const [ticketSort, setTicketSort] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "id", direction: "desc" });

//     const [downloadSelected, setDownloadSelected] = useState<string[]>([]);
//     const [downloadSort, setDownloadSort] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "date", direction: "desc" });

//     // Generic Sort Helper
//     const sortData = (data: any[], config: any) => {
//         if (!config) return data;
//         return [...data].sort((a, b) => {
//             const aVal = a[config.key] || "";
//             const bVal = b[config.key] || "";
//             if (aVal < bVal) return config.direction === "asc" ? -1 : 1;
//             if (aVal > bVal) return config.direction === "asc" ? 1 : -1;
//             return 0;
//         });
//     };

//     const sortedProjects = useMemo(() => sortData(MOCK_PROJECTS, projectSort), [projectSort]);
//     const sortedProducts = useMemo(() => {
//         const data = MOCK_LICENSES.slice(0, 2).map((l, i) => ({ ...l, productId: `145${7 + i}`, version: `1.2.${3 + i}` }));
//         return sortData(data, productSort);
//     }, [productSort]);
//     const sortedTickets = useMemo(() => sortData(MOCK_TICKETS.slice(0, 2), ticketSort), [ticketSort]);
//     const sortedDownloads = useMemo(() => {
//         const data = [
//             { id: '1', downloadId: '57423', name: 'MIPS.GNU.Tools.Package.v1.13.for.RISCV.MTI.Bar...', version: '1.2.3', size: '224.45MB', date: '27 Apr, 2025' },
//             { id: '2', downloadId: '57424', name: 'MIPS.GNU.Tools.Package.v1.14.for.RISCV.MTI.Lin...', version: '1.2.3', size: '224.45MB', date: '26 Apr, 2025' },
//         ];
//         return sortData(data, downloadSort);
//     }, [downloadSort]);

//     return (
//         <DashboardLayout>
//             <PageHeader sticky={true} className="pt-4 md:pt-6 px-4 md:px-8">
//                 <div className="text-sm mb-4">
//                     <span className="text-brand-primary font-medium cursor-pointer hover:underline underline" onClick={() => router.push('/customers')}>Customers</span>
//                     <span className="text-neutral-500 mx-1">/</span>
//                     <span className="text-brand-primary font-medium cursor-pointer hover:underline underline" onClick={() => router.push('/customers')}>Customer Details</span>
//                     <span className="text-neutral-500 mx-1">/</span>
//                     <span className="text-brand-primary font-medium cursor-pointer hover:underline underline" onClick={() => router.push(`/customers/${customerId}`)}>Aachen University</span>
//                     <span className="text-neutral-500 mx-1">/</span>
//                     <span className="text-neutral-900 font-medium">Users</span>
//                 </div>
//                 <div className="flex flex-col md:flex-row justify-between items-start gap-4 md:gap-0 mb-6">
//                     <div className="flex items-center gap-3">
//                         <h1 className="text-2xl font-bold text-neutral-900">{user.name}</h1>
//                         <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">
//                             {user.status}
//                         </span>
//                     </div>
//                     <div className="flex items-center gap-3">
//                         <button className="p-2 border border-border rounded-lg hover:bg-muted transition-colors">
//                             <MoreVertical className="w-5 h-5 text-neutral-600" />
//                         </button>
//                         <button className="flex items-center gap-2 px-4 py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-lg text-sm font-bold transition-all shadow-sm active:scale-95">
//                             <span>Edit User</span>
//                         </button>
//                     </div>
//                 </div>
//             </PageHeader>

//             <PageContent className="px-4 sm:px-6 lg:px-8 py-8">
//                 <div className="flex lg:flex-row flex-col gap-6 items-start">
//                     {/* Left Sidebar - User Details */}
//                     <div className="w-full lg:w-80 shrink-0">
//                         <Card className="shadow-sm">
//                             <h3 className="text-lg font-bold text-neutral-900 mb-8">User Details</h3>
//                             <div className="space-y-6">
//                                 {[
//                                     { label: "Username", value: user.username },
//                                     { label: "User Role", value: user.role },
//                                     { label: "Status", value: user.status, badge: "active" },
//                                     { label: "Last Logged in", value: user.lastEngaged },
//                                     { label: "Member Since", value: "Apr 14, 2023" },
//                                 ].map((field, i) => (
//                                     <div key={i} className="flex justify-between items-start gap-4">
//                                         <span className="text-sm font-medium text-neutral-400">{field.label}</span>
//                                         {field.badge ? (
//                                             <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ring-1 ring-emerald-100 shadow-sm">
//                                                 {field.value}
//                                             </span>
//                                         ) : (
//                                             <span className="text-sm font-bold text-neutral-900 text-right break-all">{field.value}</span>
//                                         )}
//                                     </div>
//                                 ))}
//                             </div>
//                         </Card>
//                     </div>

//                     {/* Main Content - Tables */}
//                     <div className="flex-1 space-y-6 w-full lg:min-w-0">
//                         {/* User Projects */}
//                         <Card className="!p-0 overflow-hidden shadow-sm">
//                             <div className="p-6 border-b border-border flex items-center justify-between">
//                                 <h3 className="text-lg font-bold text-neutral-900">User Projects (2)</h3>
//                                 <button className="text-brand-primary text-xs font-bold hover:underline underline">Manage Projects</button>
//                             </div>
//                             <DataTable
//                                 data={sortedProjects}
//                                 onSelectRow={(id) => setProjectSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                                 onSelectAll={() => setProjectSelected(prev => prev.length === MOCK_PROJECTS.length ? [] : MOCK_PROJECTS.map(p => p.id))}
//                                 selectedIds={projectSelected}
//                                 onSort={(key) => setProjectSort(prev => prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" })}
//                                 sortConfig={projectSort}
//                                 columns={[
//                                     { label: "Name", key: "name", sortable: true, render: (p: any) => <span className="font-bold text-neutral-900">{p.name}</span> },
//                                     { label: "Description", key: "description", sortable: true, render: (p: any) => <span className="text-neutral-500 font-medium truncate max-w-sm block">{p.description}</span> },
//                                     { label: "Status", key: "status", sortable: true, render: (p: any) => <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">{p.status}</span> }
//                                 ]}
//                                 actions={null}
//                             />
//                         </Card>

//                         {/* Visible Products */}
//                         <Card className="!p-0 overflow-hidden shadow-sm">
//                             <div className="p-6 border-b border-border">
//                                 <h3 className="text-lg font-bold text-neutral-900">Visible Products (2)</h3>
//                             </div>
//                             <DataTable
//                                 data={sortedProducts}
//                                 onSelectRow={(id) => setProductSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                                 onSelectAll={() => setProductSelected(prev => prev.length === sortedProducts.length ? [] : sortedProducts.map(p => (p as any).productId))}
//                                 selectedIds={productSelected}
//                                 onSort={(key) => setProductSort(prev => prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" })}
//                                 sortConfig={productSort}
//                                 columns={[
//                                     { label: "ID", key: "productId", sortable: true, render: (l: any) => <span className="font-bold text-neutral-900 line-clamp-1">{l.productId}</span> },
//                                     { label: "Product Name", key: "product", sortable: true, render: (l: any) => <span className="font-bold text-neutral-900">{l.product}</span> },
//                                     { label: "Version", key: "version", sortable: true, render: (l: any) => <span className="text-neutral-500 font-medium">{l.version}</span> },
//                                     { label: "Status", key: "status", sortable: true, render: () => <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">Published</span> }
//                                 ]}
//                                 actions={null}
//                             />
//                         </Card>

//                         {/* Associated Tickets */}
//                         <Card className="!p-0 overflow-hidden shadow-sm">
//                             <div className="p-6 border-b border-border">
//                                 <h3 className="text-lg font-bold text-neutral-900">Associated Tickets (2)</h3>
//                             </div>
//                             <DataTable
//                                 data={sortedTickets}
//                                 onSelectRow={(id) => setTicketSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                                 onSelectAll={() => setTicketSelected(prev => prev.length === sortedTickets.length ? [] : sortedTickets.map(p => p.id))}
//                                 selectedIds={ticketSelected}
//                                 onSort={(key) => setTicketSort(prev => prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" })}
//                                 sortConfig={ticketSort}
//                                 columns={[
//                                     { label: "ID", key: "id", sortable: true, render: (t: any) => <span className="font-bold text-neutral-900">{t.id}</span> },
//                                     { label: "Subject", key: "subject", sortable: true, render: (t: any) => <span className="text-neutral-500 font-medium line-clamp-1">{t.subject}</span> },
//                                     { label: "Project", key: "project", sortable: true, render: (t: any) => <span className="font-bold text-neutral-900">{t.project}</span> },
//                                     {
//                                         label: "Status", key: "status", sortable: true, render: (t: any) => (
//                                             <span className={`px-3 py-1 rounded-full text-[11px] font-bold shadow-sm ${t.status === 'In Progress' ? 'bg-purple-50 text-purple-700 ring-1 ring-purple-100' :
//                                                 t.status === 'Open' ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-100' :
//                                                     'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100'
//                                                 }`}>
//                                                 {t.status}
//                                             </span>
//                                         )
//                                     }
//                                 ]}
//                                 actions={null}
//                             />
//                         </Card>

//                         {/* Downloads */}
//                         <Card className="!p-0 overflow-hidden shadow-sm">
//                             <div className="p-6 border-b border-border">
//                                 <h3 className="text-lg font-bold text-neutral-900">Downloads (2)</h3>
//                             </div>
//                             <DataTable
//                                 data={sortedDownloads}
//                                 onSelectRow={(id) => setDownloadSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                                 onSelectAll={() => setDownloadSelected(prev => prev.length === sortedDownloads.length ? [] : sortedDownloads.map(p => p.id))}
//                                 selectedIds={downloadSelected}
//                                 onSort={(key) => setDownloadSort(prev => prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" })}
//                                 sortConfig={downloadSort}
//                                 columns={[
//                                     { label: "ID", key: "downloadId", sortable: true, render: (d: any) => <span className="font-bold text-neutral-900">{d.downloadId}</span> },
//                                     { label: "Name", key: "name", sortable: true, render: (d: any) => <span className="text-neutral-500 font-medium truncate max-w-xs block">{d.name}</span> },
//                                     { label: "Download Version", key: "version", sortable: true, render: (d: any) => <span className="text-neutral-500 font-medium">{d.version}</span> },
//                                     { label: "Size", key: "size", sortable: true, render: (d: any) => <span className="text-neutral-500 font-medium">{d.size}</span> },
//                                     { label: "Date Downloaded", key: "date", sortable: true, render: (d: any) => <span className="text-neutral-500 font-medium">{d.date}</span> }
//                                 ]}
//                                 actions={null}
//                             />
//                         </Card>
//                     </div>
//                 </div>
//             </PageContent>
//         </DashboardLayout>
//     );
// }
