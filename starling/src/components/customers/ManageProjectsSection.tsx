// "use client";

// import React, { useState } from "react";
// import { UseFormReturn, useFieldArray } from "react-hook-form";
// import { Plus, X, Star, ChevronDown, Trash2 } from "lucide-react";
// import { Input } from "@/components/ui/input";
// import { Button } from "@/components/ui/button";
// import { Badge } from "@/components/ui/badge";
// import {
//   FormControl,
//   FormField,
//   FormItem,
//   FormLabel,
//   FormMessage,
// } from "@/components/ui/form";
// import {
//   Select,
//   SelectContent,
//   SelectItem,
//   SelectTrigger,
//   SelectValue,
// } from "@/components/ui/select";
// import { EnrichProfileData, Project } from "@/lib/schemas/customer";
// import { cn } from "@/lib/utils";

// interface ManageProjectsSectionProps {
//   form: any;
// }

// export function ManageProjectsSection({ form }: ManageProjectsSectionProps) {
//   const [isAdding, setIsAdding] = useState(false);
//   const { fields: projects, append, remove } = useFieldArray({
//     control: form.control,
//     name: "projects",
//   });

//   const [newProject, setNewProject] = useState<Project>({
//     name: "",
//     products: [],
//     users: [],
//     customerEngineers: [],
//     description: "",
//   });

//   const [errors, setErrors] = useState<Record<string, string>>({});

//   const validate = () => {
//     const newErrors: Record<string, string> = {};
//     if (!newProject.name) newErrors.name = "Project name is required";
//     if (newProject.products.length === 0) newErrors.products = "Select at least one product";
//     if (newProject.users.length === 0) newErrors.users = "Select at least one user";
//     if (newProject.customerEngineers.length === 0) newErrors.customerEngineers = "Select at least one customer engineer";
//     if (!newProject.description || newProject.description.length < 10)
//       newErrors.description = "Description must be at least 10 characters";

//     setErrors(newErrors);
//     return Object.keys(newErrors).length === 0;
//   };

//   const handleAddProject = () => {
//     if (validate()) {
//       append(newProject);
//       setNewProject({
//         name: "",
//         products: [],
//         users: [],
//         customerEngineers: [],
//         description: "",
//       });
//       setErrors({});
//       setIsAdding(false);
//     }
//   };

//   const productOptions = ["21806 - RISC-V MTI toolchain v1.14", "HaloMesh", "Starlink-V"];
//   const userOptions = ["Alina Torres", "Daniel Kim", "Thomas Nguyen"];
//   const engineerOptions = ["Kurt Martin", "Dan the Man", "Sam Groves"];

//   if (isAdding) {
//     return (
//       <div className="bg-card border border-[#ccc] p-8 rounded-[16px] space-y-6">
//         <h3 className="text-xl font-bold text-neutral-900">Add new project</h3>

//         <div className="space-y-5">
//           <div className="space-y-2">
//             <Input
//               value={newProject.name}
//               onChange={(e) => setNewProject({ ...newProject, name: e.target.value })}
//               placeholder="Project name"
//               className={cn("h-12 bg-card border-[#ccc] rounded-xl text-[15px]", errors.name && "border-red-500")}
//             />
//             {errors.name && <p className="text-xs text-red-500 font-medium ml-1">{errors.name}</p>}
//           </div>

//           <div className="space-y-2">
//             <MultiSelect
//               label="Select products"
//               options={productOptions}
//               selected={newProject.products}
//               onChange={(vals) => setNewProject({ ...newProject, products: vals })}
//               error={!!errors.products}
//             />
//             {errors.products && <p className="text-xs text-red-500 font-medium ml-1">{errors.products}</p>}
//           </div>

//           <div className="space-y-2">
//             <MultiSelect
//               label="Select users"
//               options={userOptions}
//               selected={newProject.users}
//               onChange={(vals) => setNewProject({ ...newProject, users: vals })}
//               error={!!errors.users}
//             />
//             {errors.users && <p className="text-xs text-red-500 font-medium ml-1">{errors.users}</p>}
//           </div>

//           <div className="space-y-2">
//             <MultiSelect
//               label="Select customer engineers"
//               options={engineerOptions}
//               selected={newProject.customerEngineers}
//               onChange={(vals) => setNewProject({ ...newProject, customerEngineers: vals })}
//               showStars
//               error={!!errors.customerEngineers}
//             />
//             {errors.customerEngineers && <p className="text-xs text-red-500 font-medium ml-1">{errors.customerEngineers}</p>}
//           </div>

//           <div className="space-y-2">
//             <Input
//               value={newProject.description}
//               onChange={(e) => setNewProject({ ...newProject, description: e.target.value })}
//               placeholder="Project description"
//               className={cn("h-12 bg-card border-[#ccc] rounded-xl text-[15px]", errors.description && "border-red-500")}
//             />
//             {errors.description && <p className="text-xs text-red-500 font-medium ml-1">{errors.description}</p>}
//           </div>
//         </div>

//         <div className="flex justify-end gap-3 pt-4">
//           <Button
//             variant="outline"
//             onClick={() => { setIsAdding(false); setErrors({}); }}
//             className="px-10 py-4 border-border text-foreground rounded-lg font-bold text-sm h-11"
//           >
//             Cancel
//           </Button>
//           <Button
//             onClick={handleAddProject}
//             disabled={
//               !newProject.name.trim() ||
//               newProject.products.length === 0 ||
//               newProject.users.length === 0 ||
//               newProject.customerEngineers.length === 0 ||
//               newProject.description.trim().length < 10
//             }
//             className="px-10 py-2 bg-[#EC4899] hover:bg-[#D43D87] text-white rounded-lg font-bold text-sm h-11 transition-colors  disabled:cursor-not-allowed disabled:bg-neutral-400 disabled:text-neutral-900"
//           >
//             Add project
//           </Button>
//         </div>
//       </div>
//     );
//   }

//   if (projects.length === 0) {
//     return (
//       <div className="bg-card border border-[#ccc] h-[310px] rounded-[16px] flex flex-col items-center justify-center text-center p-8">
//         <div className="w-14 h-14 bg-card border border-[#ECECED] rounded-2xl flex items-center justify-center mb-6 shadow-sm">
//           <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
//             <path d="M20 7H4V5H20V7ZM20 9H4V21H20V9ZM2 5C2 3.89543 2.89543 3 4 3H20C21.1046 3 22 3.89543 22 5V21C22 22.1046 21.1046 23 20 23H4C2.89543 23 2 22.1046 2 21V5Z" fill="#EC4899" />
//           </svg>
//         </div>
//         <h3 className="text-md text-neutral-900 mb-2">No Projects Added</h3>
//         <p className="text-neutral-400 text-[15px] mb-8 leading-relaxed">
//           Add projects that will be part of this customer
//         </p>
//         <Button
//           onClick={() => setIsAdding(true)}
//           className="bg-card border border-border text-neutral-900 font-bold px-8 py-3 rounded-lg hover:bg-muted h-11 text-sm shadow-sm transition-colors"
//         >
//           Add Project
//         </Button>
//       </div>
//     );
//   }

//   return (
//     <div className="bg-card border border-[#ccc] rounded-[16px] shadow-[0px_4px_24px_0px_rgba(0,0,0,0.04)] space-y-6 overflow-hidden">
//       <div className="p-6 border-b border-[#ccc] flex items-center justify-between bg-[#f5f5f6]">
//         <h3 className="text-lg font-bold text-neutral-900">Projects Created ({projects.length})</h3>
//         <Button
//           variant="outline"
//           onClick={() => setIsAdding(true)}
//           className="bg-card border-border text-neutral-900 font-bold px-4 py-2 rounded-lg h-10 text-[13px] hover:bg-muted transition-colors"
//         >
//           Add New Project
//         </Button>
//       </div>

//       <div className="space-y-4 px-8">
//         {projects.map((proj: any, index) => (
//           <div key={proj.id || index} className="relative group  rounded-2xl hover:border-pink-200 hover:bg-pink-50/10 transition-all duration-200">
//             <div className="flex justify-between items-start mb-1">
//               <h4 className="text-neutral-900 text-lg">{proj.name}</h4>
//               <button
//                 onClick={(e) => { e.preventDefault(); remove(index); }}
//                 className="text-neutral-300 hover:text-red-500 transition-colors p-1"
//                 aria-label="Delete project"
//               >
//                 {/* <Trash2 className="w-5 h-5" /> */}
//               </button>
//             </div>
//             <p className="text-[15px] text-neutral-500 leading-relaxed line-clamp-3 mb-4">{proj.description}</p>
//           </div>
//         ))}
//       </div>
//     </div>
//   );
// }

// interface MultiSelectProps {
//   label: string;
//   options: string[];
//   selected: string[];
//   onChange: (vals: string[]) => void;
//   showStars?: boolean;
//   error?: boolean;
// }

// function MultiSelect({ label, options, selected, onChange, showStars, error }: MultiSelectProps) {
//   const [isOpen, setIsOpen] = useState(false);

//   const toggleOption = (opt: string) => {
//     if (selected.includes(opt)) {
//       onChange(selected.filter((item) => item !== opt));
//     } else {
//       onChange([...selected, opt]);
//     }
//   };

//   return (
//     <div className="relative space-y-2">
//       <div
//         className={cn(
//           "min-h-[48px] p-2 bg-card border border-[#ccc] rounded-xl flex flex-wrap gap-2 cursor-pointer items-center pr-10 transition-all duration-200",
//           isOpen && "border-pink-300 ring-4 ring-pink-50",
//           error && "border-red-500"
//         )}
//         onClick={() => setIsOpen(!isOpen)}
//       >
//         {selected.length === 0 ? (
//           <span className="text-neutral-400 px-3 text-[15px]">{label}</span>
//         ) : (
//           <div className="flex flex-wrap gap-2 px-1">
//             {selected.map((val) => (
//               <Badge
//                 key={val}
//                 className="bg-pink-50 text-pink-600 hover:bg-pink-100 border-none rounded-[8px] px-3 py-1.5 flex items-center gap-2 text-[13px] font-bold shadow-sm"
//               >
//                 {val}
//                 {showStars && (val === "Kurt Martin" || val === "Dan the Man") && (
//                   <Star className={cn("w-3.5 h-3.5", val === "Kurt Martin" ? "fill-yellow-400 text-yellow-400" : "text-neutral-300")} />
//                 )}
//                 <X
//                   className="w-3.5 h-3.5 cursor-pointer hover:text-pink-800 transition-colors"
//                   onClick={(e) => { e.stopPropagation(); toggleOption(val); }}
//                 />
//               </Badge>
//             ))}
//           </div>
//         )}
//         <ChevronDown className={cn("absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[#ccc] transition-transform duration-200", isOpen && "rotate-180")} />
//       </div>

//       {isOpen && (
//         <div className="absolute z-50 top-full left-0 w-full mt-2 bg-card border border-[#ECECED] rounded-2xl shadow-[0px_12px_48px_0px_rgba(0,0,0,0.12)] py-2 max-h-[280px] overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
//           {options.map((opt) => (
//             <div
//               key={opt}
//               className={cn(
//                 "px-5 py-3 hover:bg-muted cursor-pointer text-[15px] flex items-center justify-between transition-colors",
//                 selected.includes(opt) && "bg-pink-50/50 text-pink-700"
//               )}
//               onClick={() => toggleOption(opt)}
//             >
//               <div className="flex items-center gap-3">
//                 <div className={cn(
//                   "w-5 h-5 rounded-[6px] border-2 flex items-center justify-center transition-all duration-200",
//                   selected.includes(opt) ? "bg-[#EC4899] border-[#EC4899]" : "border-[#ccc] bg-card"
//                 )}>
//                   {selected.includes(opt) && <X className="w-3.5 h-3.5 text-white stroke-[3px]" />}
//                 </div>
//                 <span className={cn("font-medium", selected.includes(opt) && "font-bold")}>{opt}</span>
//               </div>
//               {showStars && (
//                 <Star className={cn(
//                   "w-5 h-5 transition-colors",
//                   opt === "Kurt Martin" ? "fill-yellow-400 text-yellow-400" :
//                     (selected.includes(opt) && opt === "Dan the Man") ? "fill-yellow-400 text-yellow-400" : "text-neutral-200"
//                 )} />
//               )}
//             </div>
//           ))}
//         </div>
//       )}
//     </div>
//   );
// }
