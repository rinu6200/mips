// "use client";

// import React from "react";

// interface CatalogHardwareCardProps {
//   line: string;
//   model: string;
//   accentColor: string; // Tailwind color class like "bg-pink-600"
//   accentHex: string;   // Hex color for shadow/glow
// }

// export function CatalogHardwareCard({ line, model, accentColor, accentHex }: CatalogHardwareCardProps) {
//   return (
//     <div className="relative group w-[120px] h-[160px] md:w-[140px] md:h-[180px] shrink-0">
//       <div className="absolute inset-0 bg-neutral-800 rounded-lg shadow-lg overflow-hidden border border-border/50">
//         {/* Accents */}
//         <div
//           className={`absolute top-0 right-0 w-16 h-16 transform translate-x-8 -translate-y-8 rotate-45 opacity-90 shadow-[0_0_10px_rgba(255,255,255,0.2)] ${accentColor}`}
//           style={{ boxShadow: `0 0 15px ${accentHex}99` }}
//         ></div>
//         <div className={`absolute top-2 right-0 w-16 h-16 transform translate-x-8 -translate-y-8 rotate-45 opacity-50 ${accentColor}`}></div>

//         {/* Content */}
//         <div className="relative h-full p-4 flex flex-col">
//           <div className={`mt-auto mb-0.5 text-[8px] font-bold tracking-widest uppercase`} style={{ color: accentHex }}>
//             {line}
//           </div>
//           <div className="text-sm md:text-base font-bold text-white leading-tight mb-4">
//             {model}
//           </div>

//           {/* Logo at Bottom */}
//           <div className="mt-auto self-end">
//             <div className="w-6 h-6 opacity-30">
//               <svg viewBox="0 0 24 24" fill="white" className="w-full h-full">
//                 <path d="M12,2L4.5,20.29L5.21,21L12,18L18.79,21L19.5,20.29L12,2Z" />
//               </svg>
//             </div>
//           </div>
//         </div>
//       </div>
//     </div>
//   );
// }
