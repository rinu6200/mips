// "use client";

// import React, { useState } from 'react';
// import { useParams, useRouter } from 'next/navigation';
// import { SectionHeader } from '@/components/layout/SectionHeader';
// import { ProductDeliverablesPanel } from '../components/ProductDeliverablesPanel';

// export default function AddDeliverablesPage() {
//   const router = useRouter();
//   const { productId } = useParams();

//   const [catalogId, setCatalogId] = useState('');
//   const [selectedDeliverables, setSelectedDeliverables] = useState<string[]>([]);
//   const [errors, setErrors] = useState<Record<string, string>>({});
//   const [isSubmitting, setIsSubmitting] = useState(false);
//   const [showToast, setShowToast] = useState(false);

//   const handleAddDeliverables = async () => {
//     // Validate required fields
//     const newErrors: Record<string, string> = {};
//     if (!catalogId) newErrors.catalogId = 'IP Catalog Level is required';

//     if (Object.keys(newErrors).length > 0) {
//       setErrors(newErrors);
//       // Optional: Add an error if no deliverables are selected, but enforce at least one deliverable manually.
//       if (catalogId && selectedDeliverables.length === 0) {
//         setErrors({ ...newErrors, deliverables: 'At least one deliverable must be selected' });
//       }
//       return;
//     }

//     if (selectedDeliverables.length === 0) {
//       setErrors({ deliverables: 'At least one deliverable must be selected' });
//       return;
//     }

//     setErrors({});
//     setIsSubmitting(true);

//     // Mock Payload Creation
//     const payload = {
//       catalogId,
//       deliverables: selectedDeliverables
//     };

//     console.log("Adding Deliverables payload:", payload);

//     // Mock API Call delay
//     await new Promise(resolve => setTimeout(resolve, 800));

//     // On Success
//     setShowToast(true);
//     setTimeout(() => {
//       router.push(`/products/${productId}`);
//     }, 1500);
//   };

//   const handleCancel = () => {
//     router.push(`/products/${productId}`);
//   };

//   return (
//     <div className="min-h-screen bg-[bg-neutral-50] pb-12 relative">
//       {/* Top Banner Success Toast Overlay */}
//       {showToast && (
//         <div className="fixed top-4 left-1/2 transform -translate-x-1/2 bg-green-50 text-green-800 border flex items-center border-green-200 shadow-md rounded-lg px-4 py-3 z-[100] animate-in fade-in slide-in-from-top-2">
//           <svg className="w-5 h-5 mr-3 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
//             <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
//           </svg>
//           <span className="font-medium text-sm">Deliverables added successfully! Redirecting...</span>
//         </div>
//       )}

//       <div className="max-w-[1500px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 md:pt-5">
//         <SectionHeader
//           title="Add Deliverables"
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
//                 onClick={handleAddDeliverables}
//                 disabled={isSubmitting}
//                 className="px-6 py-2 bg-pink-600 hover:bg-pink-700 border border-transparent rounded-md text-white text-sm font-semibold transition-all shadow-sm disabled:opacity-50 flex items-center min-w-[140px] justify-center active:scale-95"
//               >
//                 {isSubmitting ? (
//                   <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
//                     <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
//                     <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
//                   </svg>
//                 ) : null}
//                 {isSubmitting ? "Adding..." : "Add Deliverables"}
//               </button>
//             </>
//           }
//         />

//         <div className="mt-8 px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
//           {/* Left Side: Catalog Information */}
//           <div className="lg:col-span-5 h-full">
//             <div className="bg-transparent overflow-hidden">
//               <div className="py-2">
//                 <h2 className="text-lg font-bold text-neutral-900 mb-6">Catalog</h2>
//               </div>
//               <div className="space-y-6">
//                 <div>
//                   <label className="block text-sm font-medium text-neutral-700 mb-1.5">
//                     Select IP Catalog Level <span className="text-red-500">*</span>
//                   </label>
//                   <select
//                     value={catalogId}
//                     onChange={(e) => setCatalogId(e.target.value)}
//                     className={`w-full border ${errors.catalogId ? 'border-red-500 focus:ring-red-500' : 'border-border focus:ring-pink-500'} rounded-md px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:border-transparent focus:ring-2 bg-card transition-shadow`}
//                   >
//                     <option value="">Select an IP Catalog Level</option>
//                     <option value="p6600">P6600</option>
//                     <option value="i6500">I6500</option>
//                     <option value="m6250">M6250</option>
//                   </select>
//                   {errors.catalogId && <p className="mt-1.5 text-xs text-red-500">{errors.catalogId}</p>}
//                 </div>
//               </div>
//             </div>
//           </div>

//           {/* Right Side: Deliverables Panel */}
//           <div className="lg:col-span-7 h-full">
//             <ProductDeliverablesPanel
//               catalogId={catalogId}
//               selectedDeliverables={selectedDeliverables}
//               onChange={setSelectedDeliverables}
//               error={errors.deliverables}
//             />
//           </div>
//         </div>
//       </div>
//     </div>
//   );
// }
