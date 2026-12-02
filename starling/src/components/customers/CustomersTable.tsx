// "use client";

// import React from "react";
// import {
//   Table,
//   TableBody,
//   TableCell,
//   TableHead,
//   TableHeader,
//   TableRow,
// } from "@/components/ui/table";
// import { Checkbox } from "@/components/ui/checkbox";
// import { Badge } from "@/components/ui/badge";
// import { cn } from "@/lib/utils";

// export interface Customer {
//   id: string;
//   name: string;
//   noOfProjects: number;
//   noOfActiveTickets: number;
//   status: "Active" | "Inactive";
//   geography: string;
//   lastActiveLogin: string;
// }

// interface CustomersTableProps {
//   data: Customer[];
// }

// export function CustomersTable({ data }: CustomersTableProps) {
//   const [selectedIds, setSelectedIds] = React.useState<string[]>([]);

//   const toggleAll = () => {
//     if (selectedIds.length === data.length) {
//       setSelectedIds([]);
//     } else {
//       setSelectedIds(data.map((t) => t.id));
//     }
//   };

//   const toggleOne = (id: string) => {
//     setSelectedIds((prev) =>
//       prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
//     );
//   };

//   return (
//     <div className="customer-card-container overflow-hidden text-neutral-900 shadow-[0px_4px_24px_0px_rgba(0,0,0,0.04)] rounded-xl border bg-card overflow-hidden shadow-sm">
//       <Table>
//         <TableHeader className="customer-table-header">
//           <TableRow className="hover:bg-transparent border-b-0">
//             <TableHead className="w-12 px-6 h-14">
//               <Checkbox
//                 checked={selectedIds.length === data.length && data.length > 0}
//                 onCheckedChange={toggleAll}
//               />
//             </TableHead>
//             <TableHead className="h-14 font-semibold text-neutral-900">
//               Customer Name <span className="ml-1 text-[10px]">▼</span>
//             </TableHead>
//             <TableHead className="h-14 text-right font-semibold text-neutral-900">
//               No. of Projects <span className="ml-1 text-[10px]">▼</span>
//             </TableHead>
//             <TableHead className="h-14 text-right font-semibold text-neutral-900">
//               No of Active Tickets <span className="ml-1 text-[10px]">▼</span>
//             </TableHead>
//             <TableHead className="h-14 text-right font-semibold text-neutral-900 pr-6">
//               Status <span className="ml-1 text-[10px]">▼</span>
//             </TableHead>
//           </TableRow>
//         </TableHeader>
//         <TableBody>
//           {data.length === 0 ? (
//             <TableRow>
//               <TableCell colSpan={5} className="h-32 text-center text-neutral-500">
//                 No results.
//               </TableCell>
//             </TableRow>
//           ) : (
//             data.map((customer) => (
//               <TableRow
//                 key={customer.id}
//                 className="hover:bg-[#F9FAFB] transition-colors border-b last:border-0"
//               >
//                 <TableCell className="px-6 py-4">
//                   <Checkbox
//                     checked={selectedIds.includes(customer.id)}
//                     onCheckedChange={() => toggleOne(customer.id)}
//                   />
//                 </TableCell>
//                 <TableCell className="font-medium text-neutral-900">
//                   {customer.name}
//                 </TableCell>
//                 <TableCell className="text-right text-neutral-600">
//                   {customer.noOfProjects}
//                 </TableCell>
//                 <TableCell className="text-right text-neutral-600">
//                   {customer.noOfActiveTickets}
//                 </TableCell>
//                 <TableCell className="text-right pr-6">
//                   <Badge
//                     variant="outline"
//                     className={cn(
//                       "font-semibold rounded-full border-none",
//                       customer.status === "Active"
//                         ? "customer-status-active hover:opacity-80"
//                         : "customer-status-inactive hover:opacity-80"
//                     )}
//                   >
//                     {customer.status}
//                   </Badge>
//                 </TableCell>
//               </TableRow>
//             ))
//           )}
//         </TableBody>
//       </Table>
//     </div>
//   );
// }
