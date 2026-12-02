// "use client";

// import React, { useState, useMemo } from "react";
// import { useParams, useRouter } from "next/navigation";
// import { Deliverable } from "../types/deliverable.types";
// import { DashboardLayout } from "@/components/layout/DashboardLayout";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { PageContent } from "@/components/layout/PageContent";
// import { Search, ChevronDown, Check, X, FileText, ChevronRight, ChevronUp } from "lucide-react";
// import { MOCK_DELIVERABLES, Product } from "../mockData";
// import { DeliverableDetailsCard } from "../components/DeliverableDetailsCard";
// import { EditDeliverableModal } from "../components/EditDeliverableModal";
// import { ProductsTable } from "../components/ProductsTable";
// import { VersionsTable, VersionItem } from "../components/VersionsTable";

// const RAW_RELATED_PRODUCTS: Product[] = [
//   {
//     id: "10198",
//     name: "CPU M6500",
//     version: "1.2",
//     status: "Active" as any,
//     creationDate: "Apr 27, 2025"
//   }
// ];

// export default function DeliverableDetailsPage() {
//   const { productId, deliverableId } = useParams();
//   const router = useRouter();
//   const [activeTab, setActiveTab] = useState("Visible to Projects");
//   const [isEditModalOpen, setIsEditModalOpen] = useState(false);

//   // States for ProductsTable
//   const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
//   const [productSortConfig, setProductSortConfig] = useState<{ key: keyof Product; direction: "asc" | "desc" } | null>(null);

//   // States for VersionsTable
//   const [selectedVersionIds, setSelectedVersionIds] = useState<string[]>([]);
//   const [versionSortConfig, setVersionSortConfig] = useState<{ key: keyof VersionItem; direction: "asc" | "desc" } | null>(null);

//   const mockVersions: VersionItem[] = [
//     { id: "v1.3", name: "Windows 64-bit Installer", badge: "New Version", status: "Published", creationDate: "Today", version: "v1.3", isLatest: true },
//     { id: "v1.2", name: "Windows 64-bit Installer", badge: "Current", status: "Published", creationDate: "Apr 27, 2025", version: "v1.2" },
//     { id: "v1.1", name: "Windows 64-bit Installer", status: "Published", creationDate: "Apr 27, 2024", version: "v1.1" }
//   ];

//   const deliverable = MOCK_DELIVERABLES.find(d => d.id === deliverableId) || MOCK_DELIVERABLES[0];

//   const tabs = ["Visible to Projects", "Associated Tickets", "Related Products", "Versions"];

//   const sortedRelatedProducts = useMemo(() => {
//     const result = [...RAW_RELATED_PRODUCTS];
//     if (productSortConfig) {
//       result.sort((a, b) => {
//         const key = productSortConfig.key;
//         const aVal = String(a[key] || "");
//         const bVal = String(b[key] || "");
//         if (aVal < bVal) return productSortConfig.direction === "asc" ? -1 : 1;
//         if (aVal > bVal) return productSortConfig.direction === "asc" ? 1 : -1;
//         return 0;
//       });
//     }
//     return result;
//   }, [productSortConfig]);

//   return (
//     <DashboardLayout>
//       <PageHeader sticky={true} className="pt-4 md:pt-6 px-4 md:px-8">
//         <div className="text-sm mb-4">
//           <span className="text-brand-primary font-medium cursor-pointer hover:underline" onClick={() => router.push('/products')}>Products</span>
//           <span className="text-neutral-500 mx-1">/</span>
//           <span className="text-brand-primary font-medium cursor-pointer hover:underline" onClick={() => router.push(`/products/${productId}`)}>Product Details</span>
//           <span className="text-neutral-500 mx-1">/</span>
//           <span className="text-brand-primary font-medium">Deliverable Details</span>
//         </div>
//         <div className="flex flex-col md:flex-row justify-between items-start gap-4 md:gap-0 mb-6">
//           <div className="flex items-center gap-3">
//             <h1 className="text-2xl font-bold text-neutral-900 truncate max-w-4xl">{deliverable.description || deliverable.name}</h1>
//             <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-xs font-bold">
//               {deliverable.status}
//             </span>
//           </div>
//           <div className="flex items-center gap-3">
//             <button
//               onClick={() => setIsEditModalOpen(true)}
//               className="px-6 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 hover:bg-muted transition-colors"
//             >
//               Edit Deliverable
//             </button>
//           </div>
//         </div>
//       </PageHeader>

//       <PageContent className="px-4 sm:px-6 lg:px-8">

//         <PageHeader containerClassName="border-b border-border" className="">
//           <div className="flex gap-8">
//             {tabs.map((tab) => (
//               <button
//                 key={tab}
//                 onClick={() => setActiveTab(tab)}
//                 className={`py-3 text-sm font-semibold transition-colors border-b-2 ${activeTab === tab ? "border-pink-600 text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-700"
//                   }`}
//               >
//                 {tab}
//               </button>
//             ))}
//           </div>
//         </PageHeader>
//         <div className="flex gap-6 flex-col lg:flex-row py-8">
//           <div className="flex-1 space-y-6 lg:min-w-0">
//             {activeTab === "Visible to Projects" && (
//               <div className="bg-card rounded-2xl border border-border p-10 min-h-[400px] shadow-sm">
//                 <h3 className="text-xl font-bold text-neutral-900 mb-8">Projects (0)</h3>
//                 <div className="flex flex-col items-start justify-center text-neutral-500">
//                   <p className="text-sm font-medium">There are no projects related to this deliverable</p>
//                 </div>
//               </div>
//             )}

//             {activeTab === "Associated Tickets" && (
//               <div className="bg-card rounded-2xl border border-border p-10 min-h-[400px] shadow-sm">
//                 <h3 className="text-xl font-bold text-neutral-900 mb-8">Tickets (0)</h3>
//                 <div className="flex flex-col items-start justify-center text-neutral-500">
//                   <p className="text-sm font-medium">There are no tickets related to this deliverable</p>
//                 </div>
//               </div>
//             )}

//             {activeTab === "Related Products" && (
//               <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col p-6 space-y-4">
//                 <h3 className="text-lg font-bold text-neutral-800">Products ({sortedRelatedProducts.length})</h3>

//                 <div className="flex flex-wrap gap-3">
//                   <div className="relative max-w-sm flex-1 min-w-[200px]">
//                     <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
//                       <circle cx="11" cy="11" r="8"></circle>
//                       <path d="M21 21l-4.3-4.3"></path>
//                     </svg>
//                     <input
//                       type="text"
//                       placeholder="Search products"
//                       className="w-full pl-9 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-pink-500 text-sm font-medium placeholder:text-neutral-400"
//                     />
//                   </div>

//                   <button className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 bg-card hover:bg-muted transition-colors flex items-center gap-2 shadow-sm">
//                     Status
//                     <svg width="10" height="6" viewBox="0 0 10 6" fill="none" xmlns="http://www.w3.org/2000/svg">
//                       <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
//                     </svg>
//                   </button>

//                   <button className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 bg-card hover:bg-muted transition-colors flex items-center gap-2 shadow-sm">
//                     Linked Projects
//                     <svg width="10" height="6" viewBox="0 0 10 6" fill="none" xmlns="http://www.w3.org/2000/svg">
//                       <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
//                     </svg>
//                   </button>
//                 </div>

//                 <div className="pt-2">
//                   <ProductsTable
//                     products={sortedRelatedProducts}
//                     selectedIds={selectedProductIds}
//                     onSelectRow={(id) => setSelectedProductIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                     onSelectAll={() => setSelectedProductIds(selectedProductIds.length === sortedRelatedProducts.length ? [] : sortedRelatedProducts.map(p => p.id))}
//                     onManage={() => { }}
//                     sortConfig={productSortConfig}
//                     onSort={(key) => setProductSortConfig(prev => prev?.key === key ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' })}
//                   />
//                 </div>
//               </div>
//             )}

//             {activeTab === "Versions" && (
//               <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
//                 <div className="p-6 pb-4">
//                   <h3 className="text-lg font-bold text-neutral-800 mb-4">Versions (2)</h3>
//                   <div className="flex flex-wrap gap-3">
//                     <div className="relative max-w-sm flex-1 min-w-[200px]">
//                       <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
//                         <circle cx="11" cy="11" r="8"></circle>
//                         <path d="M21 21l-4.3-4.3"></path>
//                       </svg>
//                       <input
//                         type="text"
//                         placeholder="Search versions"
//                         className="w-full pl-9 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-pink-500 text-sm font-medium placeholder:text-neutral-400"
//                       />
//                     </div>

//                     <button className="px-4 py-2 border border-border rounded-lg text-sm font-bold text-neutral-700 bg-card hover:bg-muted transition-colors flex items-center gap-2 shadow-sm">
//                       Status
//                       <svg width="10" height="6" viewBox="0 0 10 6" fill="none" xmlns="http://www.w3.org/2000/svg">
//                         <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
//                       </svg>
//                     </button>
//                   </div>

//                   <div className="pt-2">
//                     <VersionsTable
//                       versions={mockVersions}
//                       selectedIds={selectedVersionIds}
//                       onSelectRow={(id) => setSelectedVersionIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id])}
//                       onSelectAll={() => setSelectedVersionIds(selectedVersionIds.length === mockVersions.length ? [] : mockVersions.map(v => v.id))}
//                       onManage={() => { }}
//                       sortConfig={versionSortConfig}
//                       onSort={(key) => setVersionSortConfig(prev => prev?.key === key ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' })}
//                     />
//                   </div>
//                 </div>
//               </div>
//             )}
//           </div>

//           <div className="w-full lg:w-96">
//             <DeliverableDetailsCard
//               details={{
//                 id: deliverable.id,
//                 version: deliverable.version,
//                 size: deliverable.size,
//                 creationDate: deliverable.creationDate,
//                 description: deliverable.description || deliverable.name,
//                 type: deliverable.type || 'Software/Binaries',
//                 releaseType: deliverable.releaseType || 'Alpha',
//                 owner: deliverable.owner || 'Kurt Martin',
//                 uploadDate: deliverable.creationDate
//               }}
//             />
//           </div>
//         </div>
//       </PageContent>

//       <EditDeliverableModal
//         isOpen={isEditModalOpen}
//         onClose={() => setIsEditModalOpen(false)}
//         onSave={(data) => {
//           console.log("Saving deliverable data:", data);
//           setIsEditModalOpen(false);
//         }}
//         initialData={{
//           name: deliverable.description || deliverable.name,
//           description: deliverable.description || deliverable.name,
//           type: deliverable.type || 'Software/Binaries',
//           releaseType: deliverable.releaseType || 'Alpha'
//         }}
//       />
//     </DashboardLayout>
//   );
// }
