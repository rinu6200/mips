
// "use client";

// import React, { useState, useMemo } from "react";
// import { Card } from "@/components/ui";
// import { ChevronDown, MoreVertical } from "lucide-react";
// import { MOCK_LICENSES, MOCK_CONTRACT, MOCK_RENEWALS } from "../mockData";
// import { DataTable } from "../components/DataTable";

// export function LicensingTab() {
//   const [searchQuery, setSearchQuery] = useState("");
//   const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "product", direction: "asc" });
//   const [currentPage, setCurrentPage] = useState(1);
//   const [itemsPerPage, setItemsPerPage] = useState(10);
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);

//   // Simulation of the image's specific data
//   const licensingData = useMemo(() => {
//     const data = [
//       { id: '1', product: 'CPU M6500', licenseType: 'Academic', users: 16, expiration: 'Sep 20, 2026', linkedProjects: ['High-Speed Bus Arbitration Simulator', 'Post-Silicon Debugger Integration'] },
//       { id: '2', product: 'FPGA Core v1.2', licenseType: 'Academic', users: 12, expiration: 'Sep 20, 2026', linkedProjects: ['MIPS-based Microcontroller Simulator', 'AI Edge Accelerator Trials'] },
//       { id: '3', product: 'SDK Toolkit v2.1', licenseType: 'Academic', users: 4, expiration: 'Sep 30, 2025', linkedProjects: ['Autonomous Lab Infrastructure Stack'] },
//       { id: '4', product: 'Network Interface', licenseType: 'Research', users: 3, expiration: 'Dec 31, 2025', linkedProjects: ['Neuromorphic Vision Processing', 'Low-Power SoC Optimization Suite'] },
//       { id: '5', product: 'Security Module v1.1', licenseType: 'Evaluation', users: 5, expiration: 'Jun 15, 2025', linkedProjects: ['Low-Power SoC Optimization Suite'] }
//     ];

//     let result = [...data];

//     if (searchQuery) {
//       const query = searchQuery.toLowerCase();
//       result = result.filter(item =>
//         item.product.toLowerCase().includes(query) ||
//         item.linkedProjects.some(p => p.toLowerCase().includes(query))
//       );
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

//   const handleSelectRow = (id: string) => {
//     setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
//   };

//   const handleSelectAll = () => {
//     setSelectedIds(prev => prev.length === licensingData.length ? [] : licensingData.map(u => u.id));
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
//     { label: "Product", key: "product", sortable: true, render: (l: any) => <span className="text-sm font-bold text-neutral-900">{l.product}</span> },
//     { label: "License Type", key: "licenseType", sortable: true, render: (l: any) => <span className="text-sm font-medium text-neutral-600">{l.licenseType}</span> },
//     { label: "Users", key: "users", sortable: true, render: (l: any) => <span className="text-sm font-medium text-neutral-900 block text-center w-full">{l.users}</span> },
//     { label: "Expiration", key: "expiration", sortable: true, render: (l: any) => <span className="text-sm font-medium text-neutral-500 whitespace-nowrap">{l.expiration}</span> },
//     {
//       label: "Linked Projects",
//       key: "linkedProjects",
//       sortable: false,
//       render: (license: any) => (
//         <span className="text-xs font-medium text-neutral-400 leading-relaxed font-bold">
//           {license.linkedProjects.join('; ')}
//         </span>
//       )
//     },
//   ];

//   return (
//     <div className="space-y-6 pt-2">
//       <div className="flex gap-6 flex-col lg:flex-row items-start">
//         <div className="flex-1 w-full lg:min-w-0">
//           <Card className="!p-0 overflow-hidden shadow-sm">
//             <div className="p-6 border-b border-border">
//               <h3 className="text-lg font-bold text-neutral-900">Currently Licensed Products ({licensingData.length})</h3>
//             </div>
//             <DataTable
//               data={licensingData}
//               columns={columns}
//               selectedIds={selectedIds}
//               onSelectRow={handleSelectRow}
//               onSelectAll={handleSelectAll}
//               onSort={handleSort}
//               sortConfig={sortConfig}
//               actions={null}
//             />
//           </Card>
//         </div>

//         <div className="w-full lg:w-[400px] space-y-6 shrink-0">
//           <Card className="shadow-sm">
//             <h3 className="text-lg font-bold text-neutral-900 mb-8">Contract Details</h3>
//             <div className="space-y-6">
//               <ContractItem label="Master Agreement" value="#UNI-10456-AC" />
//               <ContractItem label="Billing Contact" value="Dr. Werner Schmidt, Finance" />
//               <ContractItem label="Technical contact" value="Dr. Sophia Müller, Comp. Engineering" />
//               <ContractItem label="Special terms" value="Custom payment schedule aligned with academic funding cycle" />
//               <ContractItem label="Restrictions" value="No IP transfer to commercial partners without notification" />
//             </div>
//           </Card>

//           <Card className="shadow-sm">
//             <h3 className="text-lg font-bold text-neutral-900 mb-8">Renewal Timeline</h3>
//             <div className="space-y-8">
//               <RenewalItem date="Jun 15, 2025" description="Security Module evaluation ends" />
//               <RenewalItem date="Sep 30, 2025" description="SDK Toolkit renewal ($25,000)" />
//               <RenewalItem date="Dec 31, 2025" description="Network interface renewal ($12,000)" />
//               <RenewalItem date="Sep 30, 2026" description="CPU M6500 Core renewal ($75,000)" />
//             </div>
//           </Card>
//         </div>
//       </div>
//     </div>
//   );
// }

// function ContractItem({ label, value }: { label: string, value: string }) {
//   return (
//     <div className="flex justify-between gap-4">
//       <span className="text-sm font-medium text-neutral-400 min-w-[140px] whitespace-nowrap">{label}</span>
//       <span className="text-sm font-bold text-neutral-900 text-right leading-relaxed">{value}</span>
//     </div>
//   );
// }

// function RenewalItem({ date, description }: { date: string, description: string }) {
//   return (
//     <div className="flex justify-between items-start gap-4">
//       <span className="text-sm font-medium text-neutral-400 whitespace-nowrap">{date}</span>
//       <span className="text-sm font-bold text-neutral-900 text-right">{description}</span>
//     </div>
//   )
// }
