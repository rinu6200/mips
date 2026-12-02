// "use client";

// import React, { useState, useMemo } from "react";
// import { useRouter } from "next/navigation";
// import { ChevronDown } from "lucide-react";
// import { Button } from "@/components/ui/button";
// import { CustomersFilterBar, CustomerFilterState } from "./CustomersFilterBar";
// import { CustomersTable, Customer } from "./CustomersTable";
// import { TicketsPagination } from "@/components/tickets/TicketsPagination";
// import {
//   DropdownMenu,
//   DropdownMenuContent,
//   DropdownMenuItem,
//   DropdownMenuTrigger,
// } from "@/components/ui/dropdown-menu";

// // Mock Data
// export const MOCK_CUSTOMERS: Customer[] = [
//   { id: "1", name: "Aachen University", noOfProjects: 14, noOfActiveTickets: 2, status: "Active", geography: "Europe", lastActiveLogin: "2026-03-15" },
//   { id: "2", name: "Accela Microsystems", noOfProjects: 2, noOfActiveTickets: 1, status: "Active", geography: "North America", lastActiveLogin: "2026-03-14" },
//   { id: "3", name: "Accelerated Networks", noOfProjects: 5, noOfActiveTickets: 3, status: "Active", geography: "North America", lastActiveLogin: "2026-03-12" },
//   { id: "4", name: "Accent S A", noOfProjects: 4, noOfActiveTickets: 0, status: "Active", geography: "Europe", lastActiveLogin: "2026-03-10" },
//   { id: "5", name: "Actel Corporation", noOfProjects: 1, noOfActiveTickets: 0, status: "Active", geography: "North America", lastActiveLogin: "2026-03-08" },
//   { id: "6", name: "Actions Microelectronics Co. Ltd.", noOfProjects: 6, noOfActiveTickets: 2, status: "Active", geography: "Asia", lastActiveLogin: "2026-03-05" },
//   { id: "7", name: "Acute Communications Corporation", noOfProjects: 2, noOfActiveTickets: 0, status: "Active", geography: "Asia", lastActiveLogin: "2026-03-01" },
//   { id: "8", name: "Adaptec Inc.", noOfProjects: 2, noOfActiveTickets: 2, status: "Active", geography: "North America", lastActiveLogin: "2026-02-28" },
//   { id: "9", name: "Adeneo", noOfProjects: 3, noOfActiveTickets: 1, status: "Active", geography: "Europe", lastActiveLogin: "2026-02-25" },
//   { id: "10", name: "Advantech", noOfProjects: 8, noOfActiveTickets: 5, status: "Active", geography: "Asia", lastActiveLogin: "2026-02-20" },
//   { id: "11", name: "A-DATA Technology Co., Ltd.", noOfProjects: 4, noOfActiveTickets: 1, status: "Active", geography: "Asia", lastActiveLogin: "2026-03-11" },
//   { id: "12", name: "Aeroflex Gaisler AB", noOfProjects: 7, noOfActiveTickets: 4, status: "Active", geography: "Europe", lastActiveLogin: "2026-03-09" },
// ];

// export function CustomersView() {
//   const router = useRouter();
//   const [pageIndex, setPageIndex] = useState(0);
//   const [pageSize, setPageSize] = useState(10);
//   const [filters, setFilters] = useState<CustomerFilterState>({
//     search: "",
//     status: "none",
//     openTickets: "none",
//     lastActiveLogin: "none",
//     geography: "none",
//   });

//   const handleFilterChange = (key: keyof CustomerFilterState, value: string) => {
//     setFilters((prev) => ({ ...prev, [key]: value }));
//     setPageIndex(0); // Reset to first page on filter change
//   };

//   const statusOptions = Array.from(new Set(MOCK_CUSTOMERS.map((c) => c.status)));
//   const geographyOptions = Array.from(new Set(MOCK_CUSTOMERS.map((c) => c.geography)));

//   const filteredData = useMemo(() => {
//     return MOCK_CUSTOMERS.filter((customer) => {
//       if (
//         filters.search &&
//         !customer.name.toLowerCase().includes(filters.search.toLowerCase())
//       ) {
//         return false;
//       }
//       if (filters.status !== "none" && customer.status !== filters.status) return false;
//       if (filters.geography !== "none" && customer.geography !== filters.geography) return false;
//       if (filters.openTickets === "has-open" && customer.noOfActiveTickets === 0) return false;
//       if (filters.openTickets === "no-open" && customer.noOfActiveTickets > 0) return false;

//       if (filters.lastActiveLogin !== "none") {
//         const loginDate = new Date(customer.lastActiveLogin);
//         const today = new Date();
//         today.setHours(0, 0, 0, 0);

//         if (filters.lastActiveLogin === "today") {
//           if (loginDate < today) return false;
//         } else if (filters.lastActiveLogin === "this-week") {
//           const lastWeek = new Date(today);
//           lastWeek.setDate(today.getDate() - 7);
//           if (loginDate < lastWeek) return false;
//         } else if (filters.lastActiveLogin === "this-month") {
//           const lastMonth = new Date(today);
//           lastMonth.setMonth(today.getMonth() - 1);
//           if (loginDate < lastMonth) return false;
//         }
//       }

//       return true;
//     });
//   }, [filters]);

//   const pagedData = useMemo(() => {
//     const start = pageIndex * pageSize;
//     return filteredData.slice(start, start + pageSize);
//   }, [filteredData, pageIndex, pageSize]);

//   return (
//     <div className="flex flex-col h-full bg-background min-h-screen pb-12">
//       {/* Header */}
//       <div className="sticky top-0 z-30 bg-[#F5F5F6] backdrop-blur-sm border-b border-border">
//         <div className="max-w-[1400px] mx-auto px-6 sm:px-8 py-6 flex items-center justify-between">
//           <h1 className="text-2xl font-bold text-neutral-900 pl-6">Customers</h1>
//           <div className="flex items-center gap-3 pr-6">
//             <DropdownMenu>
//               <DropdownMenuTrigger asChild>
//                 <Button variant="outline" className="bg-card gap-2 font-medium px-8 py-5 border-border text-foreground font-bold h-12">
//                   View Actions <ChevronDown className="h-4 w-4" />
//                 </Button>
//               </DropdownMenuTrigger>
//               <DropdownMenuContent align="end" className="w-[180px]">
//                 <DropdownMenuItem>Export CSV</DropdownMenuItem>
//                 <DropdownMenuItem>Bulk Delete</DropdownMenuItem>
//                 <DropdownMenuItem>Mark as Inactive</DropdownMenuItem>
//               </DropdownMenuContent>
//             </DropdownMenu>
//             <Button onClick={() => router.push("/customers/new")} className="flex items-center gap-2 bg-[#EC4899] hover:bg-[#D43D87] text-white px-8 py-5 rounded-lg font-semibold transition-all shadow-sm hover:shadow-md h-12">
//               Create New Customer
//             </Button>
//           </div>
//         </div>
//       </div>

//       <div className="px-8 py-8 max-w-[1400px] w-full mx-auto">
//         <div className="px-6">
//           <CustomersFilterBar
//             filters={filters}
//             onFilterChange={handleFilterChange}
//             statusOptions={statusOptions}
//             geographyOptions={geographyOptions}
//           />

//           <CustomersTable data={pagedData} />

//           <TicketsPagination
//             currentPage={pageIndex}
//             pageSize={pageSize}
//             totalItems={filteredData.length}
//             onPageChange={setPageIndex}
//             onPageSizeChange={setPageSize}
//           />
//         </div>
//       </div>
//     </div>
//   );
// }
