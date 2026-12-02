// "use client";

// import React, { useState, useMemo } from "react";
// import { useParams, useRouter } from "next/navigation";
// import { Deliverable } from "../types/deliverable.types";
// import { DashboardLayout } from "@/components/layout/DashboardLayout";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { PageContent } from "@/components/layout/PageContent";
// import { Card } from "@/components/ui";
// import { Info, ChevronDown, Search, SlidersHorizontal } from "lucide-react";
// import { MOCK_PRODUCT_DETAILS, MOCK_DELIVERABLES } from "../mockData";
// import { DeliverablesTable } from "../components/DeliverablesTable";
// import { ProductDetailsOverviewTab } from "../tabs/ProductDetailsOverviewTab";
// import { DataTable } from "@/modules/customers/components/DataTable";

// interface Ticket {
//   id: string;
//   priority: 'high' | 'medium' | 'low';
//   subject: string;
//   status: string;
//   assignee: { name: string; initials: string; color: string } | null;
// }

// const MOCK_TICKETS: Ticket[] = [
//   { id: "1457", priority: "high", subject: "Integration error with peripheral bus", status: "In Progress", assignee: { name: "Matt Jhonson", initials: "MJ", color: "bg-teal-700" } },
//   { id: "1456", priority: "medium", subject: "Documentation discrepancy in pin diagram", status: "Open", assignee: null },
//   { id: "1452", priority: "low", subject: "Sample code compilation failure", status: "Awaiting Customer", assignee: { name: "David Chen", initials: "DC", color: "bg-fuchsia-800" } }
// ];

// interface LinkedProject {
//   id: string;
//   subject: string;
//   status: string;
//   users: number;
//   tickets: number;
// }

// const MOCK_PROJECTS: LinkedProject[] = [
//   { id: "1", subject: "AI Edge Accelerator Trials", status: "Active", users: 14, tickets: 4 },
//   { id: "2", subject: "Autonomous Lab Infrastructure Stack", status: "Active", users: 10, tickets: 2 },
//   { id: "3", subject: "Cryptographic Accelerator Implementation", status: "Active", users: 8, tickets: 3 },
//   { id: "4", subject: "FPGA Security Validation Framework", status: "Active", users: 11, tickets: 3 }
// ];

// interface ProductVersion {
//   id: string;
//   name: string;
//   badge?: "Current";
//   status: string;
//   creationDate: string;
//   version: string;
//   isLatest?: boolean;
// }

// const MOCK_PRODUCT_VERSIONS: ProductVersion[] = [
//   { id: "v1.2", name: "CPU M6500", badge: "Current", status: "Published", creationDate: "Apr 27, 2025", version: "v1.2", isLatest: true },
//   { id: "v1.1", name: "CPU M6500", status: "Published", creationDate: "Apr 27, 2024", version: "v1.1" }
// ];

// export default function ProductDetailsPage() {
//   const { productId } = useParams();
//   const router = useRouter();
//   const [activeTab, setActiveTab] = useState("Overview");
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);
//   const [sortConfig, setSortConfig] = useState<{ key: keyof Deliverable; direction: "asc" | "desc" } | null>(null);

//   const [selectedTicketIds, setSelectedTicketIds] = useState<string[]>([]);
//   const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
//   const [selectedVersionIds, setSelectedVersionIds] = useState<string[]>([]);

//   const versionColumns = [
//     {
//       label: "Name",
//       key: "name",
//       sortable: true,
//       render: (item: ProductVersion) => (
//         <div className="flex items-center gap-3">
//           <span className="font-semibold text-sm text-neutral-700">{item.name}</span>
//           {item.badge === "Current" && (
//             <span className="inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-brand-primary/10 text-brand-primary">
//               Current
//             </span>
//           )}
//         </div>
//       )
//     },
//     {
//       label: "Status",
//       key: "status",
//       sortable: true,
//       render: (item: ProductVersion) => (
//         <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold shadow-sm bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
//           {item.status}
//         </span>
//       )
//     },
//     { label: "Creation Date", key: "creationDate", sortable: true, render: (item: ProductVersion) => <span className="text-sm font-medium text-neutral-700">{item.creationDate}</span> },
//     {
//       label: "Version",
//       key: "version",
//       sortable: true,
//       render: (item: ProductVersion) => (
//         <span className="text-sm font-medium text-neutral-700">
//           {item.version}
//           {item.isLatest && <span className="text-neutral-400 font-normal ml-1">(latest)</span>}
//         </span>
//       )
//     }
//   ];

//   const projectColumns = [
//     { label: "Subject", key: "subject", sortable: true, render: (item: LinkedProject) => <span className="font-semibold text-sm text-neutral-700">{item.subject}</span> },
//     {
//       label: "Status",
//       key: "status",
//       sortable: true,
//       render: (item: LinkedProject) => (
//         <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold shadow-sm bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
//           {item.status}
//         </span>
//       )
//     },
//     { label: "Users", key: "users", sortable: true, render: (item: LinkedProject) => <span className="text-sm font-medium text-neutral-700">{item.users}</span> },
//     { label: "Tickets", key: "tickets", sortable: true, render: (item: LinkedProject) => <span className="text-sm font-medium text-neutral-700">{item.tickets}</span> }
//   ];

//   const ticketColumns = [
//     { label: "ID", key: "id", sortable: true, render: (item: Ticket) => <span className="font-bold text-neutral-700">{item.id}</span> },
//     {
//       label: "Priority",
//       key: "priority",
//       sortable: true,
//       render: (item: Ticket) => (
//         <div className="flex items-center gap-1.5">
//           {item.priority === 'high' && (
//             <>
//               <div className="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-red-400 text-white text-[10px] font-bold">!</div>
//               <div className="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-red-400 text-white text-[10px] font-bold">!</div>
//               <div className="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-red-400 text-white text-[10px] font-bold">!</div>
//             </>
//           )}
//           {item.priority === 'medium' && (
//             <>
//               <div className="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-yellow-400 text-white text-[10px] font-bold">!</div>
//               <div className="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-yellow-400 text-white text-[10px] font-bold">!</div>
//               <div className="w-[3px] h-[3px] rounded-full bg-neutral-300 ml-1"></div>
//             </>
//           )}
//           {item.priority === 'low' && (
//             <>
//               <div className="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-neutral-400 text-white text-[10px] font-bold">!</div>
//               <div className="w-[3px] h-[3px] rounded-full bg-neutral-300 ml-1"></div>
//               <div className="w-[3px] h-[3px] rounded-full bg-neutral-300 ml-1"></div>
//             </>
//           )}
//         </div>
//       )
//     },
//     { label: "Subject", key: "subject", sortable: true, render: (item: Ticket) => <span className="font-semibold text-sm text-neutral-700">{item.subject}</span> },
//     {
//       label: "Status",
//       key: "status",
//       sortable: true,
//       render: (item: Ticket) => {
//         let bg = "bg-neutral-100 text-neutral-700";
//         if (item.status === 'In Progress') bg = "bg-purple-100/60 text-purple-700";
//         if (item.status === 'Open') bg = "bg-blue-50 text-blue-700";
//         if (item.status === 'Awaiting Customer') bg = "bg-[#FDF6B2] text-[#723B13]";
//         return <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${bg}`}>{item.status}</span>;
//       }
//     },
//     {
//       label: "Assignee",
//       key: "assignee",
//       sortable: true,
//       render: (item: Ticket) => item.assignee ? (
//         <div className="flex items-center gap-2">
//           <div className={`w-7 h-7 rounded-full flex items-center justify-center text-white text-[10px] font-bold ${item.assignee.color}`}>{item.assignee.initials}</div>
//           <span className="text-sm font-medium text-neutral-700">{item.assignee.name}</span>
//         </div>
//       ) : (
//         <span className="text-sm text-neutral-500 font-medium">Pending</span>
//       )
//     }
//   ];

//   const product = MOCK_PRODUCT_DETAILS[productId as string] || MOCK_PRODUCT_DETAILS['00001'];

//   const tabs = ["Overview", "Deliverables", "Associated Tickets", "Linked Projects", "Versions"];

//   const sortedDeliverables = useMemo(() => {
//     const result = [...MOCK_DELIVERABLES];
//     if (sortConfig) {
//       result.sort((a, b) => {
//         const key = sortConfig.key;
//         const aVal = String(a[key] || "");
//         const bVal = String(b[key] || "");
//         if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
//         if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
//         return 0;
//       });
//     }
//     return result;
//   }, [sortConfig]);

//   const handleViewDeliverable = (deliverableId: string) => {
//     router.push(`/products/${productId}/deliverables/${deliverableId}`);
//   };

//   const handleSelectRow = (id: string) => {
//     setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
//   };

//   const handleSelectAll = () => {
//     setSelectedIds(selectedIds.length === MOCK_DELIVERABLES.length ? [] : MOCK_DELIVERABLES.map(d => d.id));
//   };

//   const handleSort = (key: keyof Deliverable) => {
//     setSortConfig(prev => {
//       if (prev?.key === key) {
//         return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
//       }
//       return { key, direction: "asc" };
//     });
//   };

//   return (
//     <DashboardLayout>
//       <PageHeader sticky={true} className="pt-4 md:pt-6 px-4 md:px-8">
//         <div className="text-sm mb-4">
//           <span className="text-brand-primary font-medium cursor-pointer hover:underline underline" onClick={() => router.push('/products')}>My Products</span>
//           <span className="text-neutral-500 mx-1">/</span>
//           <span className="text-neutral-900 font-medium">Product Details</span>
//         </div>
//         <div className="flex flex-col md:flex-row justify-between items-start gap-4 md:gap-0 mb-6">
//           <div className="flex items-center gap-3">
//             <h1 className="text-2xl font-bold text-neutral-900">{product.name || "CPU M6500"}</h1>
//             <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-xs font-bold border border-emerald-100">
//               {product.status || "Active"}
//             </span>
//           </div>
//           <div className="flex items-center gap-3">
//             <button className="p-2 border border-border rounded-lg hover:bg-muted transition-colors">
//               <Info className="w-5 h-5 text-neutral-600" />
//             </button>
//             <button className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 hover:bg-muted transition-colors bg-card shadow-sm">
//               Submit Ticket
//             </button>
//             <button
//               onClick={() => router.push(`/products/${productId}/manage-access`)}
//               className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 hover:bg-muted transition-colors bg-card shadow-sm"
//             >
//               Manage Access
//             </button>
//             <button className="bg-brand-primary hover:opacity-90 text-white px-6 py-2 rounded-lg font-bold text-sm transition-all shadow-sm active:scale-95">
//               Update Version
//             </button>
//           </div>
//         </div>
//       </PageHeader>


//       <PageContent className="px-4 sm:px-6 lg:px-8">
//         <PageHeader containerClassName="border-b border-border" className="">
//           <div className="flex gap-8 overflow-x-auto no-scrollbar">
//             {tabs.map((tab) => (
//               <button
//                 key={tab}
//                 onClick={() => setActiveTab(tab)}
//                 className={`py-3 text-sm font-semibold transition-colors border-b-2 whitespace-nowrap ${activeTab === tab ? "border-brand-primary text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-700"
//                   }`}
//               >
//                 {tab}
//               </button>
//             ))}
//           </div>
//         </PageHeader>

//         {activeTab === "Overview" && (
//           <div className="pt-8">
//             <ProductDetailsOverviewTab productId={productId as string} />
//           </div>
//         )}

//         {activeTab === "Deliverables" && (
//           <div className="flex gap-6 flex-col lg:flex-row items-start py-8">
//             <div className="flex-1 space-y-6 w-full lg:min-w-0">
//               <Card>
//                 <div className="flex items-center justify-between mb-6">
//                   <h2 className="text-xl font-bold text-neutral-900">Deliverables ({MOCK_DELIVERABLES.length})</h2>
//                   <div className="flex items-center gap-3">
//                     <button className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 hover:bg-muted transition-colors bg-card">
//                       Download All Deliverables
//                     </button>
//                     <div className="relative group">
//                       <button className="flex items-center gap-2 bg-brand-primary hover:opacity-90 text-white px-5 py-2 rounded-lg font-bold text-sm transition-all shadow-sm active:scale-95">
//                         <span>Add Deliverable</span>
//                         <ChevronDown className="w-4 h-4 opacity-70" />
//                       </button>

//                       <div className="absolute right-0 mt-2 w-56 bg-card border border-border rounded-xl shadow-xl z-50 py-1 overflow-hidden opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 origin-top-right transform group-hover:scale-100 scale-95">
//                         <button
//                           className="w-full block px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary transition-colors text-left"
//                         >
//                           Add from Existing
//                         </button>
//                         <button
//                           onClick={() => router.push(`/products/${productId}/add-deliverables`)}
//                           className="w-full block px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary transition-colors text-left"
//                         >
//                           Add New
//                         </button>
//                       </div>
//                     </div>
//                   </div>
//                 </div>
//                 <DeliverablesTable
//                   deliverables={sortedDeliverables}
//                   selectedIds={selectedIds}
//                   onSelectRow={handleSelectRow}
//                   onSelectAll={handleSelectAll}
//                   onViewDetails={handleViewDeliverable}
//                   sortConfig={sortConfig}
//                   onSort={handleSort}
//                 />
//                 <div className="mt-4 text-sm text-neutral-500">
//                   1–{MOCK_DELIVERABLES.length} of {MOCK_DELIVERABLES.length} items
//                 </div>
//               </Card>
//             </div>

//             <div className="w-full lg:w-80 shrink-0">
//               <Card>
//                 <h3 className="text-lg font-bold text-neutral-900 mb-8">Product Details</h3>
//                 <div className="space-y-6">
//                   {[
//                     { label: "Product ID", value: product.id },
//                     { label: "Current Version", value: product.version },
//                     { label: "License", value: product.license },
//                     { label: "Support Level", value: product.supportLevel },
//                     { label: "Owner", value: product.owner },
//                     { label: "Creation Date", value: product.creationDate },
//                   ].map((field, i) => (
//                     <div key={i} className="flex justify-between items-start gap-4">
//                       <span className="text-sm font-medium text-neutral-400">{field.label}</span>
//                       <span className="text-sm font-medium text-neutral-900 text-right">{field.value}</span>
//                     </div>
//                   ))}
//                 </div>
//               </Card>
//             </div>
//           </div>
//         )}

//         {activeTab === "Associated Tickets" && (
//           <div className="flex gap-6 flex-col lg:flex-row items-start py-8">
//             <div className="flex-1 space-y-6 w-full lg:min-w-0">
//               <Card className="p-6 md:p-8">
//                 <h3 className="text-lg font-bold text-neutral-900 mb-6">Tickets ({MOCK_TICKETS.length})</h3>

//                 <div className="flex flex-wrap gap-3 mb-6">
//                   <div className="relative max-w-sm flex-1 min-w-[200px]">
//                     <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
//                     <input
//                       type="text"
//                       placeholder="Search tickets"
//                       className="w-full pl-9 pr-4 py-2 bg-card border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-primary text-sm font-medium placeholder:text-neutral-400"
//                     />
//                   </div>

//                   {['Status', 'Priority', 'Project'].map(filter => (
//                     <button key={filter} className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 bg-card hover:bg-muted flex items-center gap-2 transition-colors shadow-sm">
//                       {filter}
//                       <ChevronDown className="w-3.5 h-3.5" />
//                     </button>
//                   ))}
//                   <button className="px-3 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 bg-card hover:bg-muted flex items-center justify-center transition-colors shadow-sm">
//                     <SlidersHorizontal className="w-4 h-4" />
//                   </button>
//                 </div>

//                 <DataTable
//                   data={MOCK_TICKETS}
//                   columns={ticketColumns}
//                   selectedIds={selectedTicketIds}
//                   onSelectRow={(id) => setSelectedTicketIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                   onSelectAll={() => setSelectedTicketIds(selectedTicketIds.length === MOCK_TICKETS.length ? [] : MOCK_TICKETS.map(t => t.id))}
//                   pagination={{
//                     currentPage: 1,
//                     totalPages: 1,
//                     totalItems: MOCK_TICKETS.length,
//                     itemsPerPage: 3
//                   }}
//                 />
//               </Card>
//             </div>

//             <div className="w-full lg:w-80 shrink-0">
//               <Card>
//                 <h3 className="text-lg font-bold text-neutral-900 mb-8">Product Details</h3>
//                 <div className="space-y-6">
//                   {[
//                     { label: "Product ID", value: product.id },
//                     { label: "Current Version", value: product.version },
//                     { label: "License", value: product.license },
//                     { label: "Support Level", value: product.supportLevel },
//                     { label: "Creation Date", value: product.creationDate },
//                   ].map((field, i) => (
//                     <div key={i} className="flex justify-between items-start gap-4">
//                       <span className="text-sm font-medium text-neutral-400">{field.label}</span>
//                       <span className="text-sm font-medium text-neutral-900 text-right">{field.value}</span>
//                     </div>
//                   ))}
//                 </div>
//               </Card>
//             </div>
//           </div>
//         )}
//         {activeTab === "Linked Projects" && (
//           <div className="flex gap-6 flex-col lg:flex-row items-start py-8">
//             <div className="flex-1 space-y-6 w-full lg:min-w-0">
//               <Card className="p-6 md:p-8">
//                 <h3 className="text-lg font-bold text-neutral-900 mb-6">Projects ({MOCK_PROJECTS.length})</h3>

//                 <div className="flex flex-wrap gap-3 mb-6">
//                   <div className="relative max-w-sm flex-1 min-w-[200px]">
//                     <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
//                     <input
//                       type="text"
//                       placeholder="Search projects"
//                       className="w-full pl-9 pr-4 py-2 bg-card border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-primary text-sm font-medium placeholder:text-neutral-400"
//                     />
//                   </div>

//                   <button className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 bg-card hover:bg-muted flex items-center gap-2 transition-colors shadow-sm">
//                     Status
//                     <ChevronDown className="w-3.5 h-3.5" />
//                   </button>
//                 </div>

//                 <DataTable
//                   data={MOCK_PROJECTS}
//                   columns={projectColumns}
//                   selectedIds={selectedProjectIds}
//                   onSelectRow={(id) => setSelectedProjectIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                   onSelectAll={() => setSelectedProjectIds(selectedProjectIds.length === MOCK_PROJECTS.length ? [] : MOCK_PROJECTS.map(p => p.id))}
//                   pagination={{
//                     currentPage: 1,
//                     totalPages: 1,
//                     totalItems: MOCK_PROJECTS.length,
//                     itemsPerPage: 3
//                   }}
//                 />
//               </Card>
//             </div>

//             <div className="w-full lg:w-80 shrink-0">
//               <Card>
//                 <h3 className="text-lg font-bold text-neutral-900 mb-8">Product Details</h3>
//                 <div className="space-y-6">
//                   {[
//                     { label: "Product ID", value: product.id },
//                     { label: "Current Version", value: product.version },
//                     { label: "License", value: product.license },
//                     { label: "Support Level", value: product.supportLevel },
//                     { label: "Creation Date", value: product.creationDate },
//                   ].map((field, i) => (
//                     <div key={i} className="flex justify-between items-start gap-4">
//                       <span className="text-sm font-medium text-neutral-400">{field.label}</span>
//                       <span className="text-sm font-medium text-neutral-900 text-right">{field.value}</span>
//                     </div>
//                   ))}
//                 </div>
//               </Card>
//             </div>
//           </div>
//         )}
//         {activeTab === "Versions" && (
//           <div className="flex gap-6 flex-col lg:flex-row items-start py-8">
//             <div className="flex-1 space-y-6 w-full lg:min-w-0">
//               <Card className="p-6 md:p-8">
//                 <h3 className="text-lg font-bold text-neutral-900 mb-6">Versions ({MOCK_PRODUCT_VERSIONS.length})</h3>

//                 <div className="flex flex-wrap gap-3 mb-6">
//                   <div className="relative max-w-sm flex-1 min-w-[200px]">
//                     <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
//                     <input
//                       type="text"
//                       placeholder="Search versions"
//                       className="w-full pl-9 pr-4 py-2 bg-card border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-primary text-sm font-medium placeholder:text-neutral-400"
//                     />
//                   </div>

//                   <button className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 bg-card hover:bg-muted flex items-center gap-2 transition-colors shadow-sm">
//                     Status
//                     <ChevronDown className="w-3.5 h-3.5" />
//                   </button>
//                 </div>

//                 <DataTable
//                   data={MOCK_PRODUCT_VERSIONS}
//                   columns={versionColumns}
//                   selectedIds={selectedVersionIds}
//                   onSelectRow={(id) => setSelectedVersionIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                   onSelectAll={() => setSelectedVersionIds(selectedVersionIds.length === MOCK_PRODUCT_VERSIONS.length ? [] : MOCK_PRODUCT_VERSIONS.map(v => v.id))}
//                   pagination={{
//                     currentPage: 1,
//                     totalPages: 1,
//                     totalItems: MOCK_PRODUCT_VERSIONS.length,
//                     itemsPerPage: 10
//                   }}
//                 />
//               </Card>
//             </div>

//             <div className="w-full lg:w-80 shrink-0">
//               <Card>
//                 <h3 className="text-lg font-bold text-neutral-900 mb-8">Product Details</h3>
//                 <div className="space-y-6">
//                   {[
//                     { label: "Product ID", value: product.id },
//                     { label: "Current Version", value: product.version },
//                     { label: "License", value: product.license },
//                     { label: "Support Level", value: product.supportLevel },
//                     { label: "Creation Date", value: product.creationDate },
//                   ].map((field, i) => (
//                     <div key={i} className="flex justify-between items-start gap-4">
//                       <span className="text-sm font-medium text-neutral-400">{field.label}</span>
//                       <span className="text-sm font-medium text-neutral-900 text-right">{field.value}</span>
//                     </div>
//                   ))}
//                 </div>
//               </Card>
//             </div>
//           </div>
//         )}
//       </PageContent>
//     </DashboardLayout>
//   );
// }
