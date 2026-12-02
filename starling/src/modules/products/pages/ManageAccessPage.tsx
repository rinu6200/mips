// "use client";

// import React, { useState, useEffect, useMemo } from 'react';
// import { useParams, useRouter } from 'next/navigation';
// import { SectionHeader } from '@/components/layout/SectionHeader';
// import { AccessFilters } from '../components/AccessFilters';
// import { ProjectsAccessTable, ProjectAccess } from '../components/ProjectsAccessTable';
// import { ProductsPagination } from '../components/ProductsPagination';

// // Mock Data
// const MOCK_PROJECTS: ProjectAccess[] = [
//   { id: '1', projectName: 'Advanced Neuromorphic Computing Architecture Initiative', customerName: 'Acme Electronics', hasAccess: true },
//   { id: '2', projectName: 'Quantum-Resistant Cryptography Implementation Framework', customerName: 'TechSys Inc.', hasAccess: true },
//   { id: '3', projectName: 'Next-Generation Multi-Core Processing Optimization Platform', customerName: 'NexGen Solutions', hasAccess: true },
//   { id: '4', projectName: 'Enterprise-Scale Distributed Computing Infrastructure Development', customerName: 'Quantum Devices', hasAccess: false },
//   { id: '5', projectName: 'Autonomous Machine Learning Integration Acceleration Project', customerName: 'TechSys Inc.', hasAccess: false },
//   { id: '6', projectName: 'Cross-Platform Software Development Kit Enhancement Initiative', customerName: 'Acme Electronics', hasAccess: false },
//   { id: '7', projectName: 'Comprehensive System-on-Chip Performance Analysis Program', customerName: 'NexGen Solutions', hasAccess: false },
//   { id: '8', projectName: 'Integrated Power Management and Thermal Optimization Solutions', customerName: 'Quantum Devices', hasAccess: false },
//   { id: '9', projectName: 'Embedded Security Protocol Verification and Implementation Suite', customerName: 'Vertex Systems', hasAccess: false },
//   { id: '10', projectName: 'High-Efficiency Computational Acceleration Framework Development', customerName: 'Acme Electronics', hasAccess: false },
//   ...Array.from({ length: 20 }).map((_, i) => ({
//     id: `1${i + 1}`,
//     projectName: `Random Project ${i + 1}`,
//     customerName: 'Random Customer',
//     hasAccess: false
//   }))
// ];

// export default function ManageAccessPage() {
//   const router = useRouter();
//   const { productId } = useParams();
//   const [projects, setProjects] = useState<ProjectAccess[]>([]);
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);

//   // Filters
//   const [searchQuery, setSearchQuery] = useState('');
//   const [selectedProjectFilter, setSelectedProjectFilter] = useState('All');
//   const [selectedCustomerFilter, setSelectedCustomerFilter] = useState('All');

//   // Pagination Status
//   const [currentPage, setCurrentPage] = useState(1);
//   const [itemsPerPage, setItemsPerPage] = useState(10);

//   // Submission
//   const [isSubmitting, setIsSubmitting] = useState(false);
//   const [showToast, setShowToast] = useState(false);

//   useEffect(() => {
//     // Initial fetch mock
//     setProjects(MOCK_PROJECTS);
//   }, []);

//   const filteredProjects = useMemo(() => {
//     return projects.filter((p) => {
//       const matchesSearch =
//         p.projectName.toLowerCase().includes(searchQuery.toLowerCase()) ||
//         p.customerName.toLowerCase().includes(searchQuery.toLowerCase());

//       const matchesCustomer = selectedCustomerFilter === 'All' || p.customerName === selectedCustomerFilter;
//       const matchesProject = selectedProjectFilter === 'All' || p.projectName === selectedProjectFilter; // Mock project logic

//       return matchesSearch && matchesCustomer && matchesProject;
//     });
//   }, [projects, searchQuery, selectedCustomerFilter, selectedProjectFilter]);

//   const paginatedProjects = useMemo(() => {
//     const startIdx = (currentPage - 1) * itemsPerPage;
//     return filteredProjects.slice(startIdx, startIdx + itemsPerPage);
//   }, [filteredProjects, currentPage, itemsPerPage]);

//   const totalPages = Math.ceil(filteredProjects.length / itemsPerPage);

//   const handleSelectRow = (id: string) => {
//     setSelectedIds(prev =>
//       prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
//     );
//   };

//   const handleSelectAll = () => {
//     const visibleIds = paginatedProjects.map(p => p.id);
//     const allSelected = visibleIds.every(id => selectedIds.includes(id));

//     if (allSelected && visibleIds.length > 0) {
//       // Unselect visible
//       setSelectedIds(prev => prev.filter(id => !visibleIds.includes(id)));
//     } else {
//       // Select visible
//       const newSelections = new Set([...selectedIds, ...visibleIds]);
//       setSelectedIds(Array.from(newSelections));
//     }
//   };

//   const handleToggleAccess = (id: string) => {
//     setProjects(prev => prev.map(p =>
//       p.id === id ? { ...p, hasAccess: !p.hasAccess } : p
//     ));
//   };

//   const handleBulkTurnOn = () => {
//     setProjects(prev => prev.map(p =>
//       selectedIds.includes(p.id) ? { ...p, hasAccess: true } : p
//     ));
//     // Keep selections active according to common UX patterns, or clear them. UX wasn't strictly specified, keeping them is safer.
//   };

//   const handleBulkTurnOff = () => {
//     setProjects(prev => prev.map(p =>
//       selectedIds.includes(p.id) ? { ...p, hasAccess: false } : p
//     ));
//   };

//   const handleUpdateAccess = async () => {
//     setIsSubmitting(true);

//     // Mock Payload Creation
//     const accessUpdates = projects.map(p => ({
//       projectId: p.id,
//       access: p.hasAccess
//     }));

//     console.log("Updating Access permissions payload:", {
//       productId: "mock-product-id",
//       accessUpdates
//     });

//     // Mock API Call delay
//     await new Promise(resolve => setTimeout(resolve, 800));

//     // On Success
//     setShowToast(true);
//     setTimeout(() => {
//       // Redirect back
//       router.push(`/products/${productId}`);
//     }, 1500);
//   };

//   const handleCancel = () => {
//     router.push(`/products/${productId}`);
//   };

//   return (
//     <div className="min-h-screen bg-[bg-neutral-50] pb-12 relative flex flex-col">
//       {/* Top Banner Success Toast Overlay */}
//       {showToast && (
//         <div className="fixed top-4 left-1/2 transform -translate-x-1/2 bg-green-50 text-green-800 border flex items-center border-green-200 shadow-md rounded-lg px-4 py-3 z-[100] animate-in fade-in slide-in-from-top-2">
//           <svg className="w-5 h-5 mr-3 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
//             <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
//           </svg>
//           <span className="font-medium text-sm">Access permissions updated successfully! Redirecting...</span>
//         </div>
//       )}

//       <div className="max-w-[1500px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4 md:pt-5 flex-1">
//         <SectionHeader
//           title="Manage Access"
//           subtitle="Codescape GNU Tools Package"
//           icon={
//             <div className="w-8 h-8 flex items-center justify-center">
//               <svg width="40" height="40" viewBox="0 0 60 60" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-[120%] h-[120%] ml-2 transition-transform hover:scale-105 duration-300">
//                 <path d="M57.3791 13.4283H49.0508V2.41406L57.3791 13.4283Z" fill="#ff6012" />
//                 <path d="M46.4724 32.4268L31.4805 17.4126L46.4724 2.39844V32.4268Z" fill="black" />
//                 <path d="M21.2461 58.6061L31.4812 48.3558L21.2461 38.1055V58.6061Z" fill="black" />
//                 <path d="M4.36824 13.8886L2.40039 15.8594L33.1171 46.6217L35.085 44.6509L4.36824 13.8886Z" fill="#ff6012" />
//                 <path d="M7.72762 10.5214L5.75977 12.4922L36.4765 43.2545L38.4443 41.2837L7.72762 10.5214Z" fill="#ff6012" />
//                 <path d="M11.0889 7.15032L9.12109 9.12109L39.8378 39.8834L41.8057 37.9127L11.0889 7.15032Z" fill="#ff6012" />
//                 <path d="M14.4542 3.78313L12.4863 5.75391L43.2031 36.5162L45.1709 34.5455L14.4542 3.78313Z" fill="#ff6012" />
//               </svg>
//             </div>
//           }
//           actions={
//             <>
//               <button
//                 onClick={handleCancel}
//                 disabled={isSubmitting}
//                 className="px-4 py-2 border border-border rounded-md bg-card hover:bg-muted text-sm font-semibold text-neutral-700 transition-colors disabled:opacity-50"
//               >
//                 Cancel
//               </button>
//               <button
//                 onClick={handleUpdateAccess}
//                 disabled={isSubmitting}
//                 className="px-6 py-2 bg-pink-600 hover:bg-pink-700 border border-transparent rounded-md text-white text-sm font-semibold transition-all shadow-sm disabled:opacity-50 flex items-center min-w-[140px] justify-center active:scale-95"
//               >
//                 {isSubmitting ? (
//                   <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
//                     <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
//                     <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
//                   </svg>
//                 ) : null}
//                 {isSubmitting ? "Updating..." : "Update Access"}
//               </button>
//             </>
//           }
//         />

//         <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
//           <div className="mb-6">
//             <h2 className="text-xl font-bold text-neutral-900 mb-1">All Customer Projects</h2>
//             <p className="text-sm text-neutral-500">Use the toggles to control which projects have access</p>
//           </div>

//           <AccessFilters
//             searchQuery={searchQuery}
//             setSearchQuery={setSearchQuery}
//             selectedProjectFilter={selectedProjectFilter}
//             setSelectedProjectFilter={setSelectedProjectFilter}
//             selectedCustomerFilter={selectedCustomerFilter}
//             setSelectedCustomerFilter={setSelectedCustomerFilter}
//           />

//           <div>
//             {/* The table includes the bulk actions inside its head naturally as defined in the custom component matching mockup */}
//             <ProjectsAccessTable
//               projects={paginatedProjects}
//               selectedIds={selectedIds}
//               onSelectRow={handleSelectRow}
//               onSelectAll={handleSelectAll}
//               onToggleAccess={handleToggleAccess}
//               onBulkTurnOn={handleBulkTurnOn}
//               onBulkTurnOff={handleBulkTurnOff}
//             />
//           </div>

//           {filteredProjects.length > 0 && (
//             <ProductsPagination
//               currentPage={currentPage}
//               totalPages={totalPages}
//               totalItems={filteredProjects.length}
//               itemsPerPage={itemsPerPage}
//               setPage={setCurrentPage}
//               setItemsPerPage={(count) => {
//                 setItemsPerPage(count);
//                 setCurrentPage(1);
//               }}
//             />
//           )}
//         </div>
//       </div>
//     </div>
//   );
// }
