// "use client";

// import React from "react";
// import { Search, Settings2 } from "lucide-react";
// import { Input } from "@/components/ui/input";
// import {
//   Select,
//   SelectContent,
//   SelectItem,
//   SelectTrigger,
//   SelectValue,
// } from "@/components/ui/select";
// import { Button } from "@/components/ui/button";
// import { cn } from "@/lib/utils";

// export interface CustomerFilterState {
//   search: string;
//   status: string;
//   openTickets: string;
//   lastActiveLogin: string;
//   geography: string;
// }

// interface CustomersFilterBarProps {
//   filters: CustomerFilterState;
//   onFilterChange: (key: keyof CustomerFilterState, value: string) => void;
//   statusOptions: string[];
//   geographyOptions: string[];
// }

// export function CustomersFilterBar({
//   filters,
//   onFilterChange,
//   statusOptions,
//   geographyOptions,
// }: CustomersFilterBarProps) {
//   const pinkFocusClass = "focus:ring-pink-500 focus:border-pink-500";

//   return (
//     <div className="flex flex-wrap items-center gap-3 mb-8">
//       <div className="relative flex-1 min-w-[240px] max-w-xs">
//         <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
//         <Input
//           placeholder="Search customers"
//           className={cn("pl-9 bg-card border-[#ccc] h-11 rounded-xl shadow-sm", pinkFocusClass)}
//           value={filters.search}
//           onChange={(e) => onFilterChange("search", e.target.value)}
//         />
//       </div>

//       <Select
//         value={filters.status}
//         onValueChange={(value) => onFilterChange("status", value)}
//       >
//         <SelectTrigger className={cn("w-[140px] bg-card border-[#ccc] h-11 rounded-xl shadow-sm", pinkFocusClass)}>
//           <SelectValue placeholder="Status" />
//         </SelectTrigger>
//         <SelectContent>
//           <SelectItem value="none">All Statuses</SelectItem>
//           {statusOptions.map((opt) => (
//             <SelectItem key={opt} value={opt}>
//               {opt}
//             </SelectItem>
//           ))}
//         </SelectContent>
//       </Select>

//       <Select
//         value={filters.openTickets}
//         onValueChange={(value) => onFilterChange("openTickets", value)}
//       >
//         <SelectTrigger className={cn("w-[160px] bg-card border-[#ccc] h-11 rounded-xl shadow-sm", pinkFocusClass)}>
//           <SelectValue placeholder="Open Tickets" />
//         </SelectTrigger>
//         <SelectContent>
//           <SelectItem value="none">Open Tickets</SelectItem>
//           <SelectItem value="has-open">Has Open Tickets</SelectItem>
//           <SelectItem value="no-open">No Open Tickets</SelectItem>
//         </SelectContent>
//       </Select>

//       <Select
//         value={filters.lastActiveLogin}
//         onValueChange={(value) => onFilterChange("lastActiveLogin", value)}
//       >
//         <SelectTrigger className={cn("w-[180px] bg-card border-[#ccc] h-11 rounded-xl shadow-sm", pinkFocusClass)}>
//           <SelectValue placeholder="Last Active Login" />
//         </SelectTrigger>
//         <SelectContent>
//           <SelectItem value="none">Last Active Login</SelectItem>
//           <SelectItem value="today">Today</SelectItem>
//           <SelectItem value="this-week">This Week</SelectItem>
//           <SelectItem value="this-month">This Month</SelectItem>
//         </SelectContent>
//       </Select>

//       <Select
//         value={filters.geography}
//         onValueChange={(value) => onFilterChange("geography", value)}
//       >
//         <SelectTrigger className={cn("w-[140px] bg-card border-[#ccc] h-11 rounded-xl shadow-sm", pinkFocusClass)}>
//           <SelectValue placeholder="Geography" />
//         </SelectTrigger>
//         <SelectContent>
//           <SelectItem value="none">Geography</SelectItem>
//           {geographyOptions.map((opt) => (
//             <SelectItem key={opt} value={opt}>
//               {opt}
//             </SelectItem>
//           ))}
//         </SelectContent>
//       </Select>

//       <Button variant="outline" size="icon" className="h-11 w-11 rounded-xl bg-card border-[#ccc] shadow-sm">
//         <Settings2 className="h-4 w-4" />
//       </Button>
//     </div>
//   );
// }
