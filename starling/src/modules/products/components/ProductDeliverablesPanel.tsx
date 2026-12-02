// import { Card, CardContent, CardHeader } from "@/components/ui";
// import React, { useState, useEffect } from "react";

// export interface DeliverableItem {
//   id: string;
//   name: string;
// }

// interface ProductDeliverablesPanelProps {
//   catalogId: string;
//   selectedDeliverables: string[];
//   onChange: (selected: string[]) => void;
//   error?: string;
// }

// // Mock API Call
// const mockFetchDeliverables = async (catalogId: string): Promise<DeliverableItem[]> => {
//   return new Promise((resolve) => {
//     setTimeout(() => {
//       resolve([
//         { id: "del_1", name: "MIPS.GNU.Tools.Package.v1.13.for.RISCV.MTI.Bare.Metal.CentOS-6.x86_64" },
//         { id: "del_2", name: "MIPS.GNU.Tools.Package.v1.14.for.RISCV.MTI.Linux.CentOS-6.x86_64" },
//         { id: "del_3", name: "MIPS.GNU.Tools.Package.v1.14.for.RISCV.MTI.Bare.Metal.Windows.x86_64" },
//         { id: "del_4", name: "MIPS.GNU.Tools.Package.v1.13.for.RISCV.MTI.Linux.Windows.x86_64" },
//         { id: "del_5", name: "MIPS.GNU.Tools.Package.v1.14.for.RISCV.MTI.source" },
//       ]);
//     }, 600);
//   });
// };

// export function ProductDeliverablesPanel({
//   catalogId,
//   selectedDeliverables,
//   onChange,
//   error
// }: ProductDeliverablesPanelProps) {
//   const [deliverables, setDeliverables] = useState<DeliverableItem[]>([]);
//   const [isLoading, setIsLoading] = useState(false);

//   useEffect(() => {
//     if (!catalogId) {
//       setDeliverables([]);
//       onChange([]); // Clear selections when catalog goes empty
//       return;
//     }

//     let isMounted = true;
//     const loadDeliverables = async () => {
//       setIsLoading(true);
//       try {
//         const data = await mockFetchDeliverables(catalogId);
//         if (isMounted) {
//           setDeliverables(data);
//           // Optional: clear selection if changing catalog (or auto select all?)
//           // Let's clear previous selections when catalog changes.
//           onChange([]);
//         }
//       } catch (err) {
//         console.error("Failed to fetch deliverables", err);
//       } finally {
//         if (isMounted) setIsLoading(false);
//       }
//     };

//     loadDeliverables();

//     return () => {
//       isMounted = false;
//     };
//     // We intentionally do not include onChange in deps to avoid loops, only reacting to catalogId changes
//     // eslint-disable-next-line react-hooks/exhaustive-deps
//   }, [catalogId]);

//   const handleSelectAllToggle = () => {
//     if (selectedDeliverables.length === deliverables.length) {
//       // Uncheck all
//       onChange([]);
//     } else {
//       // Check all
//       onChange(deliverables.map(d => d.id));
//     }
//   };

//   const handleCheckboxToggle = (id: string) => {
//     if (selectedDeliverables.includes(id)) {
//       onChange(selectedDeliverables.filter(item => item !== id));
//     } else {
//       onChange([...selectedDeliverables, id]);
//     }
//   };

//   const isAllSelected = deliverables.length > 0 && selectedDeliverables.length === deliverables.length;

//   return (
//     <Card>
//       <CardHeader withBorder>
//         <h2 className="text-lg font-bold text-neutral-900">Product Deliverables</h2>
//       </CardHeader>
//       <CardContent className="space-y-6">
//         {!catalogId ? (
//           <div className="flex-1 flex items-center justify-center p-8">
//             <p className="text-center text-neutral-500 text-sm max-w-sm">
//               You must select a product first in the IP Catalog selector before adding deliverables.
//             </p>
//           </div>
//         ) : isLoading ? (
//           <div className="flex-1 flex items-center justify-center p-8">
//             <div className="flex flex-col items-center gap-3">
//               <svg className="animate-spin h-6 w-6 text-brand-primary" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
//                 <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
//                 <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
//               </svg>
//               <span className="text-sm font-medium text-neutral-500">Loading deliverables...</span>
//             </div>
//           </div>
//         ) : (
//           <div className="flex flex-col">
//             {/* Select All Checkbox Header row */}
//             <div className="px-5 py-4 border-b border-border bg-muted/50 flex items-center">
//               <label className="flex items-center gap-3 cursor-pointer select-none">
//                 <div className="relative flex items-center justify-center">
//                   <input
//                     type="checkbox"
//                     className="peer sr-only"
//                     checked={isAllSelected}
//                     onChange={handleSelectAllToggle}
//                   />
//                   <div className={`w-5 h-5 border rounded-md flex items-center justify-center transition-colors ${isAllSelected
//                     ? "bg-pink-600 border-pink-600 text-white"
//                     : "bg-card border-border text-transparent peer-hover:border-pink-500"
//                     }`}>
//                     <svg className="w-3.5 h-3.5" viewBox="0 0 14 14" fill="none">
//                       <path d="M3 7L6 10L11 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
//                     </svg>
//                   </div>
//                 </div>
//                 <span className="text-sm font-semibold text-neutral-900">Select All</span>
//               </label>
//             </div>

//             {/* Deliverables List */}
//             <div className="flex-1 overflow-y-auto max-h-[500px]">
//               {deliverables.length === 0 ? (
//                 <div className="p-8 text-center text-sm text-neutral-500">No deliverables found for this product.</div>
//               ) : (
//                 <ul className="flex flex-col">
//                   {deliverables.map((item, index) => {
//                     const isSelected = selectedDeliverables.includes(item.id);
//                     return (
//                       <li key={item.id} className="border-b border-border last:border-b-0 hover:bg-muted/50 transition-colors">
//                         <label className="flex flex-row items-center px-5 py-3.5 gap-3 cursor-pointer w-full group">
//                           <div className="relative flex items-center justify-center shrink-0">
//                             <input
//                               type="checkbox"
//                               className="peer sr-only"
//                               checked={isSelected}
//                               onChange={() => handleCheckboxToggle(item.id)}
//                             />
//                             <div className={`w-5 h-5 border rounded-md flex items-center justify-center transition-colors ${isSelected
//                               ? "bg-pink-600 border-pink-600 text-white"
//                               : "bg-card border-border text-transparent peer-hover:border-pink-500"
//                               }`}>
//                               <svg className="w-3.5 h-3.5" viewBox="0 0 14 14" fill="none">
//                                 <path d="M3 7L6 10L11 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
//                               </svg>
//                             </div>
//                           </div>
//                           <span className={`text-sm break-all ${isSelected ? 'text-neutral-900 font-medium' : 'text-neutral-700'}`}>
//                             {item.name}
//                           </span>
//                         </label>
//                       </li>
//                     );
//                   })}
//                 </ul>
//               )}
//             </div>

//             <div className="p-4 border-t border-border bg-card">
//               <p className="text-xs text-neutral-500">
//                 {selectedDeliverables.length} of {deliverables.length} selected
//               </p>
//             </div>
//           </div>
//         )}
//       </CardContent>
//     </Card>
//   );
// }
