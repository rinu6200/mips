// "use client";

// import React from "react";
// import { DashboardLayout } from "@/components/layout/DashboardLayout";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { PageContent } from "@/components/layout/PageContent";
// import { ProductsTabs } from "./ProductsTabs";
// import { ChevronDown } from "lucide-react";
// import Link from "next/link";

// export default function ProductsPage() {
//   return (
//     <DashboardLayout>
//       <PageHeader sticky={true}>
//         <div className="flex items-center justify-between">
//           <div>
//             <h1 className="text-2xl font-bold text-neutral-900">Products</h1>
//           </div>
//           <div className="flex items-center gap-3">
//             <button className="px-5 py-2.5 bg-card border border-border text-neutral-700 rounded-lg font-semibold hover:bg-muted transition-colors shadow-sm">
//               Manage Products
//             </button>
//             <div className="relative group">
//               <button className="flex items-center gap-2 bg-brand-primary hover:opacity-90 text-white px-5 py-2.5 rounded-lg font-semibold transition-all shadow-sm hover:shadow-md active:scale-95">
//                 <span>Create Product</span>
//                 <ChevronDown className="w-4 h-4 opacity-70" />
//               </button>

//               <div className="absolute right-0 mt-2 w-56 bg-card border border-border rounded-xl shadow-xl z-50 py-1 overflow-hidden opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 origin-top-right transform group-hover:scale-100 scale-95">
//                 <Link
//                   href="/products/create"
//                   className="w-full block px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary transition-colors"
//                 >
//                   Create New Product
//                 </Link>
//                 <Link
//                   href="/products/clone"
//                   className="w-full block px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-brand-primary/10 hover:text-brand-primary transition-colors text-left"
//                 >
//                   Clone Existing Product
//                 </Link>
//               </div>
//             </div>
//           </div>
//         </div>
//       </PageHeader>
//       <PageContent className="px-4 sm:px-6 lg:px-8">
//         <ProductsTabs />
//       </PageContent>
//     </DashboardLayout>
//   );
// }
