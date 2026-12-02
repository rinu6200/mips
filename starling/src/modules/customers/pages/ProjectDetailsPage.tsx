
// "use client";

// import React, { useState, useMemo, useRef, useEffect } from "react";
// import { useParams, useRouter } from "next/navigation";
// import { DashboardLayout } from "@/components/layout/DashboardLayout";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { PageContent } from "@/components/layout/PageContent";
// import { MoreVertical, ChevronDown, FolderPlus, UserPlus } from "lucide-react";
// import { Card } from "@/components/ui";
// import { DataTable } from "../components/DataTable";
// import { MOCK_PROJECTS, MOCK_USERS } from "../mockData";
// import { ProjectTicketsTab } from "../tabs/ProjectTicketsTab";
// import { ProjectActivityTab } from "../tabs/ProjectActivityTab";
// import { getProjects } from "../projectStore";

// function ProjectDetailsSidebar({ project }: { project: any }) {
//   return (
//     <Card className="shadow-sm">
//       <h3 className="text-lg font-bold text-neutral-900 mb-6 font-bold">Project Details</h3>
//       <div className="space-y-6">
//         <div>
//           <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest block mb-2">Description</span>
//           <p className="text-sm font-medium text-neutral-600 leading-relaxed">
//             {project.description}
//           </p>
//         </div>
//         <div className="flex justify-between items-center">
//           <span className="text-sm font-medium text-neutral-400">Created</span>
//           <span className="text-sm font-bold text-neutral-900">Apr 27, 2025</span>
//         </div>
//         <div className="flex justify-between items-center">
//           <span className="text-sm font-medium text-neutral-400">Status</span>
//           <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">Published</span>
//         </div>
//         <div>
//           <span className="text-sm font-medium text-neutral-400 block mb-3">Support Engineers</span>
//           <div className="flex items-center -space-x-2">
//             <div className="w-8 h-8 rounded-full bg-emerald-600 border-2 border-border flex items-center justify-center text-[10px] font-bold text-white shadow-sm">MJ</div>
//             <div className="w-8 h-8 rounded-full bg-pink-600 border-2 border-border flex items-center justify-center text-[10px] font-bold text-white shadow-sm">DC</div>
//             <button className="w-8 h-8 rounded-full bg-neutral-100 border-2 border-border flex items-center justify-center text-neutral-400 hover:bg-neutral-200 transition-colors shadow-sm">+</button>
//           </div>
//         </div>
//       </div>
//     </Card>
//   );
// }

// export default function ProjectDetailsPage() {
//   const { customerId, projectId } = useParams();
//   const router = useRouter();
//   const [activeTab, setActiveTab] = useState("Overview");
//   const [dropdownOpen, setDropdownOpen] = useState(false);
//   const dropdownRef = useRef<HTMLDivElement>(null);

//   const allProjects = getProjects();
//   const project = allProjects.find(p => p.id === projectId) || MOCK_PROJECTS[0];

//   // Table States
//   const [productSelected, setProductSelected] = useState<string[]>([]);
//   const [productSort, setProductSort] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "id", direction: "asc" });

//   const [userSelected, setUserSelected] = useState<string[]>([]);
//   const [userSort, setUserSort] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "name", direction: "asc" });

//   const tabs = ["Overview", "Tickets", "Activity"];

//   const projectProducts = [
//     { id: '1457', name: 'Codescape GNU Tools Package', version: '1.2.3', status: 'Published' },
//     { id: '1458', name: 'Codescape GNU Tools Package', version: '1.2.3', status: 'Published' },
//   ];

//   const projectUsers = [
//     { id: '1', username: 'alina.torres@aachen.edu', name: 'Alina Torres', avatar: 'AT', avatarColor: 'bg-emerald-600', role: 'User', status: 'Active' },
//     { id: '2', username: 'daniel.kim@aachen.edu', name: 'Daniel Kim', avatar: 'DK', avatarColor: 'bg-pink-600', role: 'User', status: 'Active' },
//     { id: '3', username: 'thomas.nguyen@aachen.edu', name: 'Thomas Nguyen', avatar: 'TN', avatarColor: 'bg-[#581c87]', role: 'User', status: 'Active' },
//   ];

//   const sortData = (data: any[], config: any) => {
//     if (!config) return data;
//     return [...data].sort((a, b) => {
//       const aVal = a[config.key] || "";
//       const bVal = b[config.key] || "";
//       if (aVal < bVal) return config.direction === "asc" ? -1 : 1;
//       if (aVal > bVal) return config.direction === "asc" ? 1 : -1;
//       return 0;
//     });
//   };

//   const sortedProducts = useMemo(() => sortData(projectProducts, productSort), [productSort]);
//   const sortedUsers = useMemo(() => sortData(projectUsers, userSort), [userSort]);

//   // Close dropdown on outside click
//   useEffect(() => {
//     function handleClickOutside(e: MouseEvent) {
//       if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
//         setDropdownOpen(false);
//       }
//     }
//     document.addEventListener("mousedown", handleClickOutside);
//     return () => document.removeEventListener("mousedown", handleClickOutside);
//   }, []);

//   const renderTabContent = () => {
//     if (activeTab === "Tickets") {
//       return <ProjectTicketsTab />;
//     }

//     if (activeTab === "Activity") {
//       return (
//         <div className="flex lg:flex-row flex-col gap-6 items-start">
//           <div className="flex-1 w-full min-w-0">
//             <ProjectActivityTab />
//           </div>
//           <div className="w-full lg:w-80 shrink-0 mt-6">
//             <ProjectDetailsSidebar project={project} />
//           </div>
//         </div>
//       );
//     }

//     // Default Overview
//     return (
//       <div className="flex lg:flex-row flex-col gap-6 items-start mt-6">
//         <div className="w-full lg:w-80 shrink-0">
//           <ProjectDetailsSidebar project={project} />
//         </div>
//         <div className="flex-1 space-y-6 w-full lg:min-w-0">
//           <Card className="!p-0 overflow-hidden shadow-sm">
//             <div className="p-6 border-b border-border"><h3 className="text-lg font-bold text-neutral-900">Visible Products ({projectProducts.length})</h3></div>
//             <DataTable
//               data={sortedProducts}
//               selectedIds={productSelected}
//               onSelectRow={(id) => setProductSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//               onSelectAll={() => setProductSelected(prev => prev.length === projectProducts.length ? [] : projectProducts.map(p => p.id))}
//               onSort={(key) => setProductSort(prev => prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" })}
//               sortConfig={productSort}
//               columns={[
//                 { label: "ID", key: "id", sortable: true, render: (p: any) => <span className="text-sm font-bold text-neutral-900">{p.id}</span> },
//                 { label: "Product Name", key: "name", sortable: true, render: (p: any) => <span className="text-sm font-bold text-neutral-900">{p.name}</span> },
//                 { label: "Version", key: "version", sortable: true, render: (p: any) => <span className="text-sm font-medium text-neutral-500">{p.version}</span> },
//                 { label: "Status", key: "status", sortable: true, render: (p: any) => <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">{p.status}</span> }
//               ]}
//               actions={null}
//             />
//           </Card>
//           <Card className="!p-0 overflow-hidden shadow-sm">
//             <div className="p-6 border-b border-border flex items-center justify-between"><h3 className="text-lg font-bold text-neutral-900">Project Users ({projectUsers.length})</h3><button className="px-4 py-1.5 border border-border rounded-lg text-xs font-bold text-neutral-900 hover:bg-muted transition-colors shadow-sm">Manage users</button></div>
//             <DataTable
//               data={sortedUsers}
//               selectedIds={userSelected}
//               onSelectRow={(id) => setUserSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//               onSelectAll={() => setUserSelected(prev => prev.length === projectUsers.length ? [] : projectUsers.map(u => u.id))}
//               onSort={(key) => setUserSort(prev => prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" })}
//               sortConfig={userSort}
//               columns={[
//                 { label: "Username / email", key: "username", sortable: true, render: (u: any) => <span className="text-sm font-medium text-neutral-500">{u.username}</span> },
//                 { label: "Name", key: "name", sortable: true, render: (u: any) => (<div className="flex items-center gap-2"><div className={`w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-white shadow-sm ${u.avatarColor}`}>{u.avatar}</div><span className="text-sm font-bold text-neutral-900">{u.name}</span></div>) },
//                 { label: "Role", key: "role", sortable: true, render: (u: any) => <span className="text-sm font-medium text-neutral-500">{u.role}</span> },
//                 { label: "Status", key: "status", sortable: true, render: (u: any) => <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">{u.status}</span> }
//               ]}
//               actions={null}
//             />
//           </Card>
//         </div>
//       </div>
//     );
//   };

//   return (
//     <DashboardLayout>
//       <PageHeader sticky={true} className="pt-4 md:pt-6 px-4 md:px-8">
//         <div className="text-sm mb-4">
//           <span className="text-brand-primary font-medium cursor-pointer hover:underline underline" onClick={() => router.push('/customers')}>Customers</span>
//           <span className="text-neutral-500 mx-1">/</span>
//           <span className="text-brand-primary font-medium cursor-pointer hover:underline underline" onClick={() => router.push(`/customers/${customerId}`)}>Aachen University</span>
//           <span className="text-neutral-500 mx-1">/</span>
//           <span className="text-neutral-900 font-medium">Projects</span>
//         </div>
//         <div className="flex flex-col md:flex-row justify-between items-start gap-4 md:gap-0 mb-6">
//           <div className="flex items-center gap-3">
//             <h1 className="text-2xl font-bold text-neutral-900">{project.name}</h1>
//             <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">
//               {project.status}
//             </span>
//           </div>
//           <div className="flex items-center gap-3">
//             <button className="p-2 border border-border rounded-lg hover:bg-muted transition-colors shadow-sm">
//               <MoreVertical className="w-5 h-5 text-neutral-600" />
//             </button>

//             {/* Create New Dropdown */}
//             <div className="relative" ref={dropdownRef}>
//               <button
//                 onClick={() => setDropdownOpen((o) => !o)}
//                 className="flex items-center gap-2 bg-pink-600 hover:bg-pink-700 text-white px-5 py-2.5 rounded-lg font-bold text-sm transition-all shadow-sm active:scale-95"
//               >
//                 <span>Create New</span>
//                 <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${dropdownOpen ? "rotate-180" : ""}`} />
//               </button>

//               {dropdownOpen && (
//                 <div className="absolute right-0 mt-2 w-48 bg-card rounded-xl shadow-lg border border-border py-1 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
//                   <button
//                     onClick={() => {
//                       setDropdownOpen(false);
//                       router.push(`/customers/${customerId}/projects/create`);
//                     }}
//                     className="w-full text-left px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary flex items-center gap-3 transition-colors"
//                   >
//                     <FolderPlus className="w-4 h-4 flex-shrink-0" />
//                     New Project
//                   </button>
//                   <button
//                     onClick={() => {
//                       setDropdownOpen(false);
//                       // Placeholder for New User
//                     }}
//                     className="w-full text-left px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary flex items-center gap-3 transition-colors"
//                   >
//                     <UserPlus className="w-4 h-4 flex-shrink-0" />
//                     New User
//                   </button>
//                 </div>
//               )}
//             </div>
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
//                 className={`py-3 text-sm font-semibold transition-colors border-b-2 whitespace-nowrap ${activeTab === tab ? "border-pink-600 text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-700"
//                   }`}
//               >
//                 {tab}
//               </button>
//             ))}
//           </div>
//         </PageHeader>
//         <div className="pb-12">
//           {renderTabContent()}
//         </div>
//       </PageContent>
//     </DashboardLayout>
//   );
// }
