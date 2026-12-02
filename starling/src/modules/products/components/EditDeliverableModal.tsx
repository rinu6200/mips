// "use client";

// import React, { useState, useRef } from "react";
// import { X, Upload } from "lucide-react";

// interface EditDeliverableModalProps {
//   isOpen: boolean;
//   onClose: () => void;
//   onSave: (data: any) => void;
//   initialData?: any;
// }

// export function EditDeliverableModal({ isOpen, onClose, onSave, initialData }: EditDeliverableModalProps) {
//   const [selectedFile, setSelectedFile] = useState<File | null>(null);
//   const fileInputRef = useRef<HTMLInputElement>(null);

//   if (!isOpen) return null;

//   const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
//     if (e.target.files && e.target.files[0]) {
//       setSelectedFile(e.target.files[0]);
//     }
//   };

//   const handleDrop = (e: React.DragEvent) => {
//     e.preventDefault();
//     if (e.dataTransfer.files && e.dataTransfer.files[0]) {
//       setSelectedFile(e.dataTransfer.files[0]);
//     }
//   };

//   return (
//     <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
//       <div className="bg-card rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in duration-200">
//         <div className="flex items-center justify-between px-6 py-4 border-b border-border">
//           <h2 className="text-xl font-bold text-neutral-900">Edit Deliverable</h2>
//           <button onClick={onClose} className="p-2 hover:bg-neutral-100 rounded-full transition-colors">
//             <X className="w-5 h-5 text-neutral-500" />
//           </button>
//         </div>

//         <div className="p-6 space-y-6">
//           <div className="space-y-4">
//             <div>
//               <label className="block text-sm font-bold text-neutral-700 mb-1.5">Name</label>
//               <textarea
//                 className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm resize-none"
//                 rows={2}
//                 defaultValue={initialData?.name}
//               />
//             </div>
//             <div>
//               <label className="block text-sm font-bold text-neutral-700 mb-1.5">Description</label>
//               <textarea
//                 className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent text-sm resize-none"
//                 rows={2}
//                 defaultValue={initialData?.description}
//               />
//             </div>
//           </div>

//           <div className="grid grid-cols-2 gap-4">
//             <div>
//               <label className="block text-sm font-bold text-neutral-700 mb-1.5">Type</label>
//               <select className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 text-sm bg-card cursor-pointer">
//                 <option>Software/Binaries</option>
//                 <option>Source Code</option>
//                 <option>Documentation</option>
//               </select>
//             </div>
//             <div>
//               <label className="block text-sm font-bold text-neutral-700 mb-1.5">Release Type</label>
//               <select className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500 text-sm bg-card cursor-pointer">
//                 <option>Alpha</option>
//                 <option>Beta</option>
//                 <option>Production</option>
//               </select>
//             </div>
//           </div>

//           <div>
//             <label className="block text-sm font-bold text-neutral-700 mb-1.5">Replace file</label>
//             <div
//               onDragOver={(e) => e.preventDefault()}
//               onDrop={handleDrop}
//               onClick={() => fileInputRef.current?.click()}
//               className="border-2 border-dashed border-border rounded-xl p-8 flex flex-col items-center justify-center text-center group hover:border-pink-300 transition-colors cursor-pointer bg-muted/50"
//             >
//               <input
//                 type="file"
//                 ref={fileInputRef}
//                 onChange={handleFileChange}
//                 className="hidden"
//               />
//               <p className="text-sm font-bold text-neutral-900 mb-1">
//                 {selectedFile ? selectedFile.name : "Drag and drop file(s)"}
//               </p>
//               <p className="text-xs text-neutral-500 mb-4">
//                 {selectedFile ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB` : "Or click browse to upload new file"}
//               </p>
//               <button
//                 type="button"
//                 className="px-4 py-1.5 border border-border rounded-lg text-sm font-bold text-neutral-700 hover:bg-card transition-colors"
//               >
//                 {selectedFile ? "Change File" : "Browse"}
//               </button>
//             </div>
//           </div>
//         </div>

//         <div className="px-6 py-4 border-t border-border flex justify-end gap-3 bg-muted/50">
//           <button
//             onClick={onClose}
//             className="px-6 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100 rounded-lg transition-colors"
//           >
//             Cancel
//           </button>
//           <button
//             onClick={() => onSave({})}
//             className="px-6 py-2 text-sm font-bold text-white bg-[#E91E63] hover:bg-pink-700 rounded-lg transition-all shadow-sm active:scale-95"
//           >
//             Save
//           </button>
//         </div>
//       </div>
//     </div>
//   );
// }
