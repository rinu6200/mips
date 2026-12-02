// "use client";

// import React from "react";

// interface DeliverableDetailsCardProps {
//   details: {
//     description?: string;
//     id: string;
//     version: string;
//     type?: string;
//     releaseType?: string;
//     size: string;
//     uploadDate?: string;
//     owner?: string;
//     creationDate: string;
//   };
// }

// export function DeliverableDetailsCard({ details }: DeliverableDetailsCardProps) {
//   const fields = [
//     { label: "Description", value: details.description, fullWidth: true },
//     { label: "Deliverable ID", value: details.id },
//     { label: "Version", value: details.version },
//     { label: "Deliverable Type", value: details.type },
//     { label: "Release Type", value: details.releaseType },
//     { label: "Size", value: details.size },
//     { label: "Upload Date", value: details.uploadDate || details.creationDate },
//     { label: "Owner", value: details.owner },
//     { label: "Creation Date", value: details.creationDate },
//   ];

//   return (
//     <div className="bg-card rounded-2xl border border-border p-8 shadow-sm h-full">
//       <h3 className="text-xl font-bold text-neutral-900 mb-8">Deliverable Details</h3>
//       <div className="space-y-6">
//         {fields.map((field, index) => (
//           <div key={index} className={`flex ${field.fullWidth ? 'flex-col gap-2' : 'justify-between items-start gap-4'}`}>
//             <span className="text-sm font-medium text-neutral-400 whitespace-nowrap">{field.label}</span>
//             <span className={`text-sm font-medium text-neutral-900 break-words whitespace-normal ${field.fullWidth ? 'w-full' : 'text-right'}`}>
//               {field.value || "N/A"}
//             </span>
//           </div>
//         ))}
//       </div>
//     </div>
//   );
// }
