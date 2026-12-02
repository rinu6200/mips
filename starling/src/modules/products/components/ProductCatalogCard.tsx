// "use client";

// import React from "react";
// import { Card } from "@/components/ui";

// export function ProductCatalogCard() {
//   return (
//     <Card className="w-full bg-[#f8f9fa] border border-border shadow-sm overflow-hidden">
//       <div className="flex flex-col lg:flex-row items-center justify-between gap-8 p-6 md:p-10">
//         {/* Left Section: Title */}
//         <div className="w-full lg:w-1/3 flex flex-col gap-4">
//           <p className="text-sm font-bold tracking-wider text-brand-primary uppercase">
//             MIPS PRODUCT CATALOG
//           </p>
//           <h2 className="text-2xl md:text-3xl font-extrabold text-neutral-800 leading-tight">
//             Solutions to complement and enhance your development capabilities
//           </h2>
//         </div>

//         {/* Middle Section: Card Mockup */}
//         <div className="w-full lg:w-1/3 flex justify-center">
//           <div className="relative group w-[200px] h-[260px] transform transition-all duration-500 hover:scale-105 active:scale-95">
//             <div className="absolute inset-0 bg-neutral-800 rounded-xl shadow-[0_20px_40px_-12px_rgba(0,0,0,0.5)] overflow-hidden border border-border/50">
//               {/* Brand Accents */}
//               <div className="absolute top-0 right-0 w-24 h-24 bg-brand-primary transform translate-x-12 -translate-y-12 rotate-45 opacity-90 shadow-[0_0_15px_rgba(255,96,18,0.5)]"></div>
//               <div className="absolute top-3 right-0 w-24 h-24 bg-brand-primary transform translate-x-12 -translate-y-12 rotate-45 opacity-50"></div>
//               {/* Content */}
//               <div className="relative h-full p-6 flex flex-col">
//                 <div className="mt-auto mb-1 text-[10px] font-bold tracking-widest text-brand-primary uppercase">
//                   CORE
//                 </div>
//                 <div className="text-xl font-bold text-white leading-tight mb-8">
//                   CPU M6500
//                 </div>
//                 {/* Logo and v1.2 at Bottom */}
//                 <div className="flex items-end justify-between mt-auto">
//                   <div className="text-[10px] font-medium text-neutral-400">
//                     v1.2
//                   </div>
//                   <div className="w-10 h-10 opacity-30">
//                     <svg viewBox="0 0 24 24" fill="white" className="w-full h-full">
//                       <path d="M12,2L4.5,20.29L5.21,21L12,18L18.79,21L19.5,20.29L12,2Z" />
//                     </svg>
//                   </div>
//                 </div>
//               </div>

//               {/* Shine Effect */}
//               <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/5 to-white/10 opacity-0 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none"></div>
//             </div>
//           </div>
//         </div>

//         {/* Right Section: Product Details */}
//         <div className="w-full lg:w-1/3 flex flex-col gap-4 text-center lg:text-left items-center lg:items-start pl-0 lg:pl-10 lg:border-l lg:border-border">
//           <div>
//             <h3 className="text-xl font-bold text-neutral-900">CPU M6500</h3>
//             <p className="text-sm text-neutral-500 leading-relaxed mt-2 max-w-xs">
//               High-performance 32-bit RISC processor core for embedded applications
//             </p>
//           </div>
//           <p className="text-sm font-semibold text-brand-primary">
//             92% of IoT customers choose this
//           </p>

//           <button className="px-6 py-2 bg-card border border-border text-neutral-800 text-sm font-bold rounded-lg hover:bg-card hover:border-border hover:shadow-sm transition-all active:scale-95">
//             Learn More
//           </button>
//         </div>
//       </div>
//     </Card>
//   );
// }
