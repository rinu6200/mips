// "use client";

// import React from "react";
// import { CatalogHardwareCard } from "./CatalogHardwareCard";
// import Link from "next/link";

// interface CatalogProductLineCardProps {
//   lineTitle: string;
//   tagline: string;
//   description: string;
//   mockup: { line: string; model: string; accentColor: string; accentHex: string };
//   products: string[];
//   taglineColor: string; // Tailwind text color like "text-brand-primary"
// }

// export function CatalogProductLineCard({
//   lineTitle,
//   tagline,
//   description,
//   mockup,
//   products,
//   taglineColor,
// }: CatalogProductLineCardProps) {
//   // Use the first product as the main link target for the whole card
//   const mainProductLink = `/products/catalog/${products[0].toLowerCase().replace(/ /g, "-")}`;

//   return (
//     <Link
//       href={mainProductLink}
//       className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden flex flex-col hover:border-border transition-all hover:shadow-md group cursor-pointer block"
//     >
//       {/* Top half: Hardware & Details */}
//       <div className="p-8 pb-4 flex items-start gap-12">
//         <CatalogHardwareCard
//           line={mockup.line}
//           model={mockup.model}
//           accentColor={mockup.accentColor}
//           accentHex={mockup.accentHex}
//         />
//         <div className="flex-1 space-y-3">
//           <h3 className="text-2xl font-bold text-neutral-800">{lineTitle}</h3>
//           <p className={`text-base font-bold italic ${taglineColor}`}>
//             {tagline}
//           </p>
//           <p className="text-sm text-neutral-500 max-w-2xl leading-relaxed">
//             {description}
//           </p>
//         </div>
//       </div>

//       {/* Divider */}
//       <div className="mx-8 border-t border-border opacity-50"></div>

//       {/* Bottom half: Product Links */}
//       <div className="mx-8 mt-auto p-4 pb-8 space-y-3 relative z-10" onClick={(e) => e.stopPropagation()}>
//         <h4 className="text-sm font-bold text-neutral-900">Products (10):</h4>
//         <div className="flex flex-wrap gap-x-3 gap-y-2">
//           {products.map((p, idx) => (
//             <React.Fragment key={p}>
//               <Link
//                 href={`/products/catalog/${p.toLowerCase().replace(/ /g, "-")}`}
//                 className="text-xs font-semibold text-brand-primary hover:text-brand-primary hover:underline transition-colors block"
//               >
//                 {p}
//               </Link>
//               {idx < products.length - 1 && (
//                 <span className="text-neutral-300 pointer-events-none text-xs">|</span>
//               )}
//             </React.Fragment>
//           ))}
//         </div>
//       </div>
//     </Link>
//   );
// }
