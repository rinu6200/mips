// import React from "react";
// import { DestinationFolderSelector } from "./DestinationFolderSelector";
// import { Card, CardContent, CardHeader } from "@/components/ui";

// export interface CreateProductFormData {
//   name: string;
//   folderId: string;
//   folderPath: string;
//   qualificationLevel: string;
//   version: string;
//   ownerId: string;
//   description: string;
// }

// interface CreateProductFormProps {
//   data: CreateProductFormData;
//   onChange: (data: CreateProductFormData) => void;
//   errors: Record<string, string>;
// }

// export function CreateProductForm({ data, onChange, errors }: CreateProductFormProps) {
//   const handleChange = (field: keyof CreateProductFormData, value: string) => {
//     onChange({ ...data, [field]: value });
//   };

//   return (
//     <Card>
//       <CardHeader withBorder>
//         <h2 className="text-xl font-bold text-neutral-900">Product Information</h2>
//       </CardHeader>
//       <CardContent className="space-y-6">
//         <div>
//           <label className="block text-sm font-medium text-neutral-700 mb-1">
//             Product Name <span className="text-red-500">*</span>
//           </label>
//           <input
//             type="text"
//             maxLength={120}
//             value={data.name}
//             onChange={(e) => handleChange("name", e.target.value)}
//             className={`w-full border ${errors.name ? 'border-red-500' : 'border-border'} rounded-md px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-pink-500`}
//           />
//           <div className="flex justify-between mt-1">
//             {errors.name ? (
//               <p className="text-xs text-red-500">{errors.name}</p>
//             ) : (
//               <div />
//             )}
//             <p className="text-xs text-neutral-400">{data.name.length}/120 characters</p>
//           </div>
//         </div>

//         <div>
//           <label className="block text-sm font-medium text-neutral-700 mb-1">
//             Select Destination Folder <span className="text-red-500">*</span>
//           </label>
//           <DestinationFolderSelector
//             value={data.folderPath}
//             onChange={(folderId, folderPath) => {
//               onChange({ ...data, folderId, folderPath });
//             }}
//             error={errors.folderId}
//           />
//         </div>

//         <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
//           <div>
//             <label className="block text-sm font-medium text-neutral-700 mb-1">
//               Qualification Level <span className="text-red-500">*</span>
//             </label>
//             <select
//               value={data.qualificationLevel}
//               onChange={(e) => handleChange("qualificationLevel", e.target.value)}
//               className="w-full border border-border rounded-md px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-pink-500 bg-card"
//             >
//               <option value="RC">RC</option>
//               <option value="GA">GA</option>
//               <option value="Alpha">Alpha</option>
//               <option value="Beta">Beta</option>
//             </select>
//           </div>

//           <div>
//             <label className="block text-sm font-medium text-neutral-700 mb-1">
//               Version <span className="text-red-500">*</span>
//             </label>
//             <input
//               type="text"
//               value={data.version}
//               onChange={(e) => handleChange("version", e.target.value)}
//               className={`w-full border ${errors.version ? 'border-red-500' : 'border-border'} rounded-md px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-pink-500`}
//             />
//             {errors.version && <p className="mt-1 text-xs text-red-500">{errors.version}</p>}
//           </div>
//         </div>

//         <div>
//           <label className="block text-sm font-medium text-neutral-700 mb-1">
//             Owner <span className="text-red-500">*</span>
//           </label>
//           <select
//             value={data.ownerId}
//             onChange={(e) => handleChange("ownerId", e.target.value)}
//             className="w-full border border-border rounded-md px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-pink-500 bg-card"
//           >
//             <option value="logged_in_user">Matt Johnson (me)</option>
//             <option value="user_2">Kurt Martin</option>
//             <option value="user_3">Sarah Connor</option>
//           </select>
//         </div>

//         <div>
//           <label className="block text-sm font-medium text-neutral-700 mb-1">
//             Description
//           </label>
//           <textarea
//             value={data.description}
//             onChange={(e) => handleChange("description", e.target.value)}
//             placeholder="Enter a description..."
//             rows={4}
//             className="w-full border border-border rounded-md px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-pink-500 resize-none"
//           />
//         </div>
//       </CardContent>
//     </Card>
//   );
// }
