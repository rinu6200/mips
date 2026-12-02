// "use client";

// import React from "react";
// import { Button } from "@/components/ui/button";

// interface EnrichProfileHeaderProps {
//   customerName: string;
//   onCancel: () => void;
//   onSave: () => void;
//   isSubmitting?: boolean;
// }

// export function EnrichProfileHeader({
//   customerName,
//   onCancel,
//   onSave,
//   isSubmitting,
// }: EnrichProfileHeaderProps) {
//   return (
//     <header className="sticky top-0 z-30 bg-[#f5f5f6] pb-5 pt-4 px-8">
//       <div className="max-w-[1400px] mx-auto px-8">
//         <div className="h-20 bg-card border border-[#ECECED] shadow-[0px_4px_24px_0px_rgba(0,0,0,0.04)] px-6 flex items-center justify-between rounded-[16px]">
//           <div className="flex items-center gap-4">
//             <div className="w-8 h-8 flex items-center justify-center">
//               <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
//                 <path d="M6 6L16 16L6 26V6Z" fill="#E91E63" />
//                 <path d="M26 6L16 16L26 26V6Z" fill="#000000" />
//               </svg>
//             </div>
//             <div className="h-6 w-[1px] bg-neutral-200 mx-1" />
//             <div>
//               <h1 className="text-lg font-bold text-neutral-900 leading-tight">Enrich Customer Profile</h1>
//               <p className="text-sm text-neutral-400 font-medium">{customerName}</p>
//             </div>
//           </div>

//           <div className="flex items-center gap-3">
//             <Button
//               variant="outline"
//               onClick={onCancel}
//               className="px-6 py-2 border-[#ccc] text-foreground rounded-lg font-bold text-sm h-10 hover:bg-muted"
//             >
//               Cancel
//             </Button>
//             <Button
//               onClick={onSave}
//               disabled={isSubmitting}
//               className="px-6 py-2 bg-[#EC4899] hover:bg-[#D43D87] text-white rounded-lg font-bold text-sm h-10 shadow-sm transition-colors"
//             >
//               {isSubmitting ? "Saving..." : "Save Profile"}
//             </Button>
//           </div>
//         </div>
//       </div>
//     </header>
//   );
// }
