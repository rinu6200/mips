// import { Card, CardContent, CardHeader } from "@/components/ui";
// import React from "react";

// export interface CloneProductFormData {
//   catalogId: string;
//   name: string;
//   qualificationLevel: string;
//   version: string;
//   ownerId: string;
//   description: string;
// }

// interface CloneProductFormProps {
//   data: CloneProductFormData;
//   onChange: (data: CloneProductFormData) => void;
//   errors: Record<string, string>;
// }

// export function CloneProductForm({ data, onChange, errors }: CloneProductFormProps) {
//   const handleChange = (field: keyof CloneProductFormData, value: string) => {
//     onChange({ ...data, [field]: value });
//   };

//   return (
//     <Card>
//       <CardHeader withBorder>
//         <h2 className="text-lg font-bold text-neutral-900">Product Information</h2>
//       </CardHeader>
//       <CardContent className="space-y-6">
//         <div>
//           <label className="block text-sm font-medium text-neutral-700 mb-1.5">
//             Select IP Catalog Level <span className="text-red-500">*</span>
//           </label>
//           <select
//             value={data.catalogId}
//             onChange={(e) => handleChange("catalogId", e.target.value)}
//             className={`w-full border ${errors.catalogId ? 'border-red-500 focus:ring-red-500' : 'border-border focus:ring-pink-500'} rounded-md px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:border-transparent focus:ring-2 bg-card transition-shadow`}
//           >
//             <option value="">Select an IP Catalog Level</option>
//             <option value="p6600">P6600</option>
//             <option value="i6500">I6500</option>
//             <option value="m6250">M6250</option>
//           </select>
//           {errors.catalogId && <p className="mt-1.5 text-xs text-red-500">{errors.catalogId}</p>}
//         </div>

//         <div>
//           <label className="block text-sm font-medium text-neutral-700 mb-1.5">
//             Product Name <span className="text-red-500">*</span>
//           </label>
//           <input
//             type="text"
//             maxLength={120}
//             value={data.name}
//             onChange={(e) => handleChange("name", e.target.value)}
//             className={`w-full border ${errors.name ? 'border-red-500 focus:ring-red-500' : 'border-border focus:ring-pink-500'} rounded-md px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:border-transparent focus:ring-2 transition-shadow`}
//           />
//           <div className="flex justify-between mt-1.5">
//             {errors.name ? (
//               <p className="text-xs text-red-500">{errors.name}</p>
//             ) : (
//               <div />
//             )}
//             <p className="text-xs text-neutral-400">{data.name.length}/120 characters</p>
//           </div>
//         </div>

//         <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
//           <div>
//             <label className="block text-sm font-medium text-neutral-700 mb-1.5">
//               Qualification Level <span className="text-red-500">*</span>
//             </label>
//             <select
//               value={data.qualificationLevel}
//               onChange={(e) => handleChange("qualificationLevel", e.target.value)}
//               className="w-full border border-border rounded-md px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:border-transparent focus:ring-2 focus:ring-pink-500 bg-card transition-shadow"
//             >
//               <option value="RC">RC</option>
//               <option value="GA">GA</option>
//               <option value="Alpha">Alpha</option>
//               <option value="Beta">Beta</option>
//             </select>
//           </div>

//           <div>
//             <label className="block text-sm font-medium text-neutral-700 mb-1.5">
//               Version <span className="text-red-500">*</span>
//             </label>
//             <input
//               type="text"
//               value={data.version}
//               onChange={(e) => handleChange("version", e.target.value)}
//               className={`w-full border ${errors.version ? 'border-red-500 focus:ring-red-500' : 'border-border focus:ring-pink-500'} rounded-md px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:border-transparent focus:ring-2 transition-shadow`}
//             />
//             {errors.version && <p className="mt-1.5 text-xs text-red-500">{errors.version}</p>}
//           </div>
//         </div>

//         <div>
//           <label className="block text-sm font-medium text-neutral-700 mb-1.5">
//             Owner <span className="text-red-500">*</span>
//           </label>
//           <select
//             value={data.ownerId}
//             onChange={(e) => handleChange("ownerId", e.target.value)}
//             className="w-full border border-border rounded-md px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:border-transparent focus:ring-2 focus:ring-pink-500 bg-card transition-shadow"
//           >
//             <option value="logged_in_user">Matt Johnson (me)</option>
//             <option value="user_2">Kurt Martin</option>
//             <option value="user_3">Sarah Connor</option>
//           </select>
//         </div>

//         <div>
//           <label className="block text-sm font-medium text-neutral-700 mb-1.5">
//             Description
//           </label>
//           <textarea
//             value={data.description}
//             onChange={(e) => handleChange("description", e.target.value)}
//             placeholder="Enter a description..."
//             rows={4}
//             className="w-full border border-border rounded-md px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:border-transparent focus:ring-2 focus:ring-pink-500 resize-none transition-shadow"
//           />
//         </div>
//       </CardContent>
//     </Card>
//   );
// }
