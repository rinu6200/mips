// "use client";

// import React, { useState, useRef, useEffect } from "react";
// import { useParams, useRouter } from "next/navigation";
// import { SectionHeader } from "@/components/layout/SectionHeader";
// import { useToast } from "@/components/ui/Toast/Toast";
// import { MOCK_CUSTOMERS } from "../mockData";
// import { addProject } from "../projectStore";

// const AVAILABLE_USERS = [
//   "Alina Torres",
//   "Daniel Kim",
//   "Thomas Nguyen",
//   "Niklas Becker",
//   "Jonas Berger",
//   "Franziska Blum",
//   "Sophia Brenner",
// ];

// const AVAILABLE_PRODUCTS = [
//   "21806 - RISC-V MTI toolchain v1.14",
//   "CPU M6500",
//   "CPU M7800",
//   "FPGA Core v1.2",
//   "SDK Toolkit v2.1",
// ];

// const AVAILABLE_ENGINEERS = [
//   "Kurt Martin",
//   "Dan the Man",
//   "Emily Chen",
//   "David Chen",
//   "Michael Wong",
// ];

// function MultiSelectDropdown({
//   label,
//   options,
//   selected,
//   onChange,
//   placeholder,
// }: {
//   label: string;
//   options: string[];
//   selected: string[];
//   onChange: (v: string[]) => void;
//   placeholder?: string;
// }) {
//   const [open, setOpen] = useState(false);
//   const containerRef = useRef<HTMLDivElement>(null);

//   // Close on outside click
//   useEffect(() => {
//     function handleClickOutside(e: MouseEvent) {
//       if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
//         setOpen(false);
//       }
//     }
//     if (open) {
//       document.addEventListener("mousedown", handleClickOutside);
//     }
//     return () => document.removeEventListener("mousedown", handleClickOutside);
//   }, [open]);

//   const toggle = (item: string) => {
//     if (selected.includes(item)) {
//       onChange(selected.filter((s) => s !== item));
//     } else {
//       onChange([...selected, item]);
//     }
//   };

//   return (
//     <div ref={containerRef} className="relative">
//       <label className="block text-sm font-medium text-neutral-700 mb-1">
//         {label}
//       </label>
//       <div
//         className="w-full min-h-[42px] border border-border rounded-md px-3 py-2 bg-card focus-within:ring-2 focus-within:ring-pink-500 cursor-pointer flex items-start justify-between gap-2"
//         onClick={() => setOpen((o) => !o)}
//       >
//         {/* Tags + placeholder */}
//         <div className="flex flex-wrap gap-2 items-center flex-1">
//           {selected.length === 0 && (
//             <span className="text-sm text-neutral-400">{placeholder || "Select..."}</span>
//           )}
//           {selected.map((s) => (
//             <span
//               key={s}
//               className="bg-brand-primary/10 text-brand-primary px-3 py-0.5 rounded-full text-sm flex items-center gap-1.5"
//             >
//               {s}
//               <button
//                 type="button"
//                 onClick={(e) => {
//                   e.stopPropagation();
//                   toggle(s);
//                 }}
//                 className="hover:text-pink-900 font-bold leading-none"
//               >
//                 ×
//               </button>
//             </span>
//           ))}
//         </div>
//         {/* Dropdown arrow — flex-aligned so it stays centred to the box regardless of tag wrapping */}
//         <div className="flex-shrink-0 self-center text-neutral-400 pointer-events-none pt-0.5">
//           <svg
//             className={`w-4 h-4 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
//             fill="none" viewBox="0 0 24 24" stroke="currentColor"
//           >
//             <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
//           </svg>
//         </div>
//       </div>

//       {open && (
//         <div className="absolute z-50 top-full mt-1 left-0 right-0 bg-card border border-border rounded-lg shadow-lg py-1 max-h-52 overflow-y-auto">
//           {options.map((option) => (
//             <div
//               key={option}
//               onMouseDown={(e) => {
//                 e.preventDefault(); // prevent blur/close before toggle
//                 toggle(option);
//               }}
//               className={`px-4 py-2 text-sm cursor-pointer flex items-center gap-3 hover:bg-muted transition-colors ${selected.includes(option) ? "text-brand-primary font-semibold" : "text-neutral-700"
//                 }`}
//             >
//               <div
//                 className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${selected.includes(option)
//                   ? "bg-pink-600 border-pink-600"
//                   : "border-border"
//                   }`}
//               >
//                 {selected.includes(option) && (
//                   <svg className="w-2.5 h-2.5 text-white" fill="currentColor" viewBox="0 0 20 20">
//                     <path
//                       fillRule="evenodd"
//                       d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
//                       clipRule="evenodd"
//                     />
//                   </svg>
//                 )}
//               </div>
//               {option}
//             </div>
//           ))}
//         </div>
//       )}
//     </div>
//   );
// }

// export default function CreateProjectPage() {
//   const { customerId } = useParams();
//   const router = useRouter();
//   const { showToast } = useToast();

//   const customer = MOCK_CUSTOMERS[customerId as string] || MOCK_CUSTOMERS["aachen-university"];

//   const [projectName, setProjectName] = useState("");
//   const [description, setDescription] = useState("");
//   const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
//   const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
//   const [selectedEngineers, setSelectedEngineers] = useState<string[]>([]);
//   const [errors, setErrors] = useState<Record<string, string>>({});
//   const [isSubmitting, setIsSubmitting] = useState(false);

//   // Navigate back to Projects tab
//   const goToProjectsTab = () => {
//     router.push(`/customers/${customerId}?tab=Projects`);
//   };

//   const handleCancel = () => {
//     goToProjectsTab();
//   };

//   const handleCreate = async () => {
//     const newErrors: Record<string, string> = {};
//     if (!projectName.trim()) newErrors.projectName = "Project name is required";
//     if (Object.keys(newErrors).length > 0) {
//       setErrors(newErrors);
//       return;
//     }

//     setErrors({});
//     setIsSubmitting(true);

//     await new Promise((resolve) => setTimeout(resolve, 800));

//     const newProject = {
//       id: Math.floor(Math.random() * 90000 + 10000).toString(),
//       name: projectName.trim(),
//       description: description.trim() || "No description provided.",
//       users: selectedUsers.length,
//       activeTickets: 0,
//       status: "Active",
//       isNew: true,
//     };

//     addProject(newProject, customerId as string);
//     showToast(`Project "${projectName}" created successfully!`, "success");

//     setTimeout(() => {
//       goToProjectsTab();
//     }, 1000);
//   };

//   return (
//     <div className="min-h-screen bg-[bg-neutral-50] pb-12">
//       <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 md:pt-5">
//         <SectionHeader
//           title="Create Project"
//           subtitle={customer.name}
//           icon={
//             <svg width="60" height="60" viewBox="0 0 60 60" fill="none" xmlns="http://www.w3.org/2000/svg">
//               <path d="M57.3791 13.4283H49.0508V2.41406L57.3791 13.4283Z" fill="#ff6012" />
//               <path d="M46.4724 32.4268L31.4805 17.4126L46.4724 2.39844V32.4268Z" fill="black" />
//               <path d="M21.2461 58.6061L31.4812 48.3558L21.2461 38.1055V58.6061Z" fill="black" />
//               <path d="M4.36824 13.8886L2.40039 15.8594L33.1171 46.6217L35.085 44.6509L4.36824 13.8886Z" fill="#ff6012" />
//               <path d="M7.72762 10.5214L5.75977 12.4922L36.4765 43.2545L38.4443 41.2837L7.72762 10.5214Z" fill="#ff6012" />
//               <path d="M11.0889 7.15032L9.12109 9.12109L39.8378 39.8834L41.8057 37.9127L11.0889 7.15032Z" fill="#ff6012" />
//               <path d="M14.4542 3.78313L12.4863 5.75391L43.2031 36.5162L45.1709 34.5455L14.4542 3.78313Z" fill="#ff6012" />
//             </svg>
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
//                 onClick={handleCreate}
//                 disabled={isSubmitting}
//                 className="px-6 py-2 bg-pink-600 hover:bg-pink-700 border border-transparent rounded-md text-white text-sm font-semibold transition-all shadow-sm disabled:opacity-50 flex items-center gap-2 min-w-[130px] justify-center"
//               >
//                 {isSubmitting ? (
//                   <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
//                     <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
//                     <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
//                   </svg>
//                 ) : null}
//                 {isSubmitting ? "Creating..." : "Create Project"}
//               </button>
//             </>
//           }
//         />

//         {/* Form — centered, max 1000px wide */}
//         <div className="max-w-[1000px] mx-auto">
//           <h2 className="text-lg font-bold text-neutral-900 mb-8">Project Information</h2>

//           <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-16 gap-y-6">
//             {/* Left column */}
//             <div className="space-y-6">
//               {/* Select Customer */}
//               <div>
//                 <label className="block text-sm font-medium text-neutral-700 mb-1">
//                   Select Customer <span className="text-red-500">*</span>
//                 </label>
//                 <div className="relative">
//                   <select
//                     defaultValue={customer.name}
//                     className="w-full appearance-none border border-border rounded-md px-3 py-2 text-sm text-neutral-900 bg-card focus:outline-none focus:ring-2 focus:ring-pink-500 pr-10"
//                   >
//                     <option>{customer.name}</option>
//                   </select>
//                   <div className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none">
//                     <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
//                       <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
//                     </svg>
//                   </div>
//                 </div>
//               </div>

//               {/* Project Name */}
//               <div>
//                 <label className="block text-sm font-medium text-neutral-700 mb-1">
//                   Project name <span className="text-red-500">*</span>
//                 </label>
//                 <input
//                   type="text"
//                   value={projectName}
//                   onChange={(e) => setProjectName(e.target.value)}
//                   placeholder="e.g. Adept Recruiting"
//                   className={`w-full border rounded-md px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-pink-500 ${errors.projectName ? "border-red-400" : "border-border"
//                     }`}
//                 />
//                 {errors.projectName && (
//                   <p className="text-xs text-red-500 mt-1">{errors.projectName}</p>
//                 )}
//               </div>

//               {/* Select Users */}
//               <MultiSelectDropdown
//                 label="Select Users"
//                 options={AVAILABLE_USERS}
//                 selected={selectedUsers}
//                 onChange={setSelectedUsers}
//                 placeholder="Select users..."
//               />

//               {/* Project Description */}
//               <div>
//                 <label className="block text-sm font-medium text-neutral-700 mb-1">
//                   Project description
//                 </label>
//                 <textarea
//                   value={description}
//                   onChange={(e) => setDescription(e.target.value)}
//                   placeholder="Describe the project goals and scope..."
//                   rows={5}
//                   className="w-full border border-border rounded-md px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-pink-500 resize-y"
//                 />
//               </div>
//             </div>

//             {/* Right column */}
//             <div className="space-y-6">
//               {/* Select Products */}
//               <MultiSelectDropdown
//                 label="Select Products"
//                 options={AVAILABLE_PRODUCTS}
//                 selected={selectedProducts}
//                 onChange={setSelectedProducts}
//                 placeholder="Select products..."
//               />

//               {/* Select Customer Engineers */}
//               <MultiSelectDropdown
//                 label="Select Customer Engineers"
//                 options={AVAILABLE_ENGINEERS}
//                 selected={selectedEngineers}
//                 onChange={setSelectedEngineers}
//                 placeholder="Select engineers..."
//               />
//             </div>
//           </div>
//         </div>
//       </div>
//     </div>
//   );
// }
