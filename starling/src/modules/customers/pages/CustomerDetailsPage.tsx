
// "use client";

// import React, { useState, useEffect, Suspense } from "react";
// import { useParams, useRouter, useSearchParams } from "next/navigation";
// import { DashboardLayout } from "@/components/layout/DashboardLayout";
// import { PageHeader } from "@/components/layout/PageHeader";
// import { PageContent } from "@/components/layout/PageContent";
// import { MoreVertical, ChevronDown } from "lucide-react";
// import { MOCK_CUSTOMERS } from "../mockData";
// import { OverviewTab } from "@/modules/customers/tabs/OverviewTab";
// import { UsersTab } from "@/modules/customers/tabs/UsersTab";
// import { ProjectsTab } from "@/modules/customers/tabs/ProjectsTab";
// import { TicketsTab } from "@/modules/customers/tabs/TicketsTab";
// import { LicensingTab } from "@/modules/customers/tabs/LicensingTab";
// import { MetricsTab } from "@/modules/customers/tabs/MetricsTab";

// function CustomerDetailsContent() {
//   const { customerId } = useParams();
//   const router = useRouter();
//   const searchParams = useSearchParams();
//   const [activeTab, setActiveTab] = useState("Overview");

//   // On mount / query change, read ?tab= param and apply it
//   useEffect(() => {
//     const tabParam = searchParams.get("tab");
//     if (tabParam) {
//       setActiveTab(tabParam);
//     }
//   }, [searchParams]);

//   const customer = MOCK_CUSTOMERS[customerId as string] || MOCK_CUSTOMERS['aachen-university'];

//   const tabs = [
//     "Overview",
//     "Users",
//     "Projects",
//     "Tickets",
//     "Product Portfolio & Licensing",
//     "Metrics"
//   ];

//   const renderTabContent = () => {
//     switch (activeTab) {
//       case "Overview":
//         return <OverviewTab customer={customer} />;
//       case "Users":
//         return <UsersTab />;
//       case "Projects":
//         return <ProjectsTab />;
//       case "Tickets":
//         return <TicketsTab />;
//       case "Product Portfolio & Licensing":
//         return <LicensingTab />;
//       case "Metrics":
//         return <MetricsTab />;
//       default:
//         return <OverviewTab customer={customer} />;
//     }
//   };

//   return (
//     <DashboardLayout>
//       <PageHeader sticky={true} className="pt-4 md:pt-6 px-4 md:px-8">
//         <div className="text-sm mb-4">
//           <span className="text-brand-primary font-medium cursor-pointer hover:underline underline" onClick={() => router.push('/customers')}>Customers</span>
//           <span className="text-neutral-500 mx-1">/</span>
//           <span className="text-neutral-900 font-medium">Customer Details</span>
//         </div>
//         <div className="flex flex-col md:flex-row justify-between items-start gap-4 md:gap-0 mb-6">
//           <div className="flex items-center gap-3">
//             <h1 className="text-2xl font-bold text-neutral-900">{customer.name}</h1>
//             <span className="bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-[11px] font-bold ring-1 ring-emerald-100 shadow-sm">
//               {customer.status}
//             </span>
//           </div>
//           <div className="flex items-center gap-3">
//             <button className="p-2 border border-border rounded-lg bg-card hover:bg-muted transition-colors shadow-sm">
//               <MoreVertical className="w-5 h-5 text-neutral-600" />
//             </button>
//             <div className="relative">
//               <button className="flex items-center gap-2 bg-pink-600 hover:bg-pink-700 text-white px-5 py-2.5 rounded-lg font-bold text-sm transition-all shadow-sm active:scale-95">
//                 <span>Create New</span>
//                 <ChevronDown className="w-4 h-4" />
//               </button>
//             </div>
//           </div>
//         </div>
//       </PageHeader>

//       <PageContent className="px-4 sm:px-6 lg:px-8">
//         <PageHeader containerClassName="border-b border-border" className="">
//           <div className="flex gap-8 overflow-x-auto no-scrollbar">
//             {tabs.map((tab) => (
//               <button
//                 key={tab}
//                 onClick={() => setActiveTab(tab)}
//                 className={`py-3 text-sm font-semibold transition-colors border-b-2 whitespace-nowrap ${activeTab === tab ? "border-pink-600 text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-700"
//                   }`}
//               >
//                 {tab}
//               </button>
//             ))}
//           </div>
//         </PageHeader>
//         <div className="py-8">
//           {renderTabContent()}
//         </div>
//       </PageContent>
//     </DashboardLayout>
//   );
// }

// export default function CustomerDetailsPage() {
//   return (
//     <Suspense fallback={
//       <div className="min-h-screen bg-[bg-neutral-50] flex items-center justify-center">
//         <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-pink-600" />
//       </div>
//     }>
//       <CustomerDetailsContent />
//     </Suspense>
//   );
// }
