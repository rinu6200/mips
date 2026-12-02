// "use client";

// import React, { useState } from "react";
// import { Users, UserPlus, Info, Trash2, ShieldCheck, Mail } from "lucide-react";
// import { Button } from "@/components/ui/button";
// import { Input } from "@/components/ui/input";
// import {
//   Select,
//   SelectContent,
//   SelectItem,
//   SelectTrigger,
//   SelectValue,
// } from "@/components/ui/select";
// import { CustomerUser } from "@/lib/schemas/customer";

// interface CustomerUsersSectionProps {
//   users: CustomerUser[];
//   onAddUser: (user: CustomerUser) => void;
//   onRemoveUser: (email: string) => void;
// }

// export function CustomerUsersSection({ users, onAddUser, onRemoveUser }: CustomerUsersSectionProps) {
//   const [isAdding, setIsAdding] = useState(false);
//   const [newUser, setNewUser] = useState<CustomerUser>({
//     fullName: "",
//     email: "",
//     role: "",
//   });

//   const handleAdd = () => {
//     if (newUser.fullName && newUser.email && newUser.role) {
//       onAddUser(newUser);
//       setNewUser({ fullName: "", email: "", role: "" });
//       setIsAdding(false);
//     }
//   };

//   if (!isAdding && users.length === 0) {
//     return (
//       <div className="bg-card border text-neutral-900 border-[#ccc]  rounded-[16px] p-8 flex flex-col items-center justify-center text-center">
//         <div className="w-12 h-12 bg-pink-100 rounded-xl flex items-center justify-center mb-4">
//           <Users className="w-6 h-6 text-pink-600" />
//         </div>
//         <h3 className="text-md text-neutral-900 mb-2">No Users Added</h3>
//         <p className="text-neutral-500 mb-6 ">Add users who will be part of this customer</p>
//         <Button
//           variant="outline"
//           onClick={() => setIsAdding(true)}
//           className="px-8 border-border text-foreground font-semibold h-11"
//         >
//           Add User
//         </Button>
//       </div>
//     );
//   }

//   if (isAdding) {
//     return (
//       <div className="bg-card border text-neutral-900 border-[#ccc] rounded-[16px] p-8">
//         <h3 className="text-lg font-bold text-neutral-900 mb-6">Add new user</h3>
//         <div className="space-y-4">
//           <Input
//             placeholder="Full Name"
//             className="h-11 rounded-xl focus:ring-pink-500 border-[#ccc]"
//             value={newUser.fullName}
//             onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
//           />
//           <Input
//             placeholder="Email Address"
//             className="h-11 rounded-xl focus:ring-pink-500 border-[#ccc]"
//             value={newUser.email}
//             onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
//           />
//           <Select
//             value={newUser.role}
//             onValueChange={(val) => setNewUser({ ...newUser, role: val })}
//           >
//             <SelectTrigger className="h-11 rounded-xl focus:ring-pink-500 border-[#ccc]">
//               <SelectValue placeholder="Select Role" />
//             </SelectTrigger>
//             <SelectContent>
//               <SelectItem value="Admin">Admin</SelectItem>
//               <SelectItem value="Editor">Editor</SelectItem>
//               <SelectItem value="Viewer">Viewer</SelectItem>
//             </SelectContent>
//           </Select>
//           <div className="flex gap-3 pt-4 justify-end">
//             <Button
//               variant="outline"
//               className="h-10 border-border text-foreground rounded-xl px-10 py-2"
//               onClick={() => setIsAdding(false)}
//             >
//               Cancel
//             </Button>
//             <Button
//               className="h-10 bg-pink-500 hover:bg-pink-600 text-white rounded-xl disabled:text-neutral-900 disabled:bg-neutral-400 px-10 py-2"
//               disabled={!newUser.fullName || !newUser.email || !newUser.role}
//               onClick={handleAdd}
//             >
//               Add user
//             </Button>
//           </div>
//         </div>
//       </div>
//     );
//   }

//   return (
//     <div className="bg-card border text-neutral-900 border-[#ccc] shadow-[0px_4px_24px_0px_#0000000A] rounded-[16px] overflow-hidden">
//       <div className="p-6 border-b border-[#ccc] flex items-center justify-between bg-[#f5f5f6]">
//         <h3 className="text-lg font-bold text-neutral-900">Users to be invited ({users.length})</h3>
//         <Button
//           variant="outline"
//           size="sm"
//           onClick={() => setIsAdding(true)}
//           className="h-9 border-border text-foreground rounded-lg text-xs font-bold"
//         >
//           Add New User
//         </Button>
//       </div>
//       <div className="divide-y divide-[#ccc]">
//         {users.map((user) => (
//           <div key={user.email} className="p-6 flex items-center justify-between group hover:bg-muted transition-colors">
//             <div className="flex items-center gap-4">
//               <div className="w-10 h-10 bg-neutral-100 rounded-full flex items-center justify-center">
//                 <Users className="w-5 h-5 text-neutral-400" />
//               </div>
//               <div>
//                 <p className="font-bold text-neutral-900 text-sm">{user.fullName}</p>
//                 <div className="flex items-center gap-2 text-neutral-500">
//                   <span className="text-[13px]">{user.email}</span>
//                   <div className="flex items-center gap-1 bg-neutral-100 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider">
//                     <ShieldCheck className="w-3 h-3" />
//                     {user.role}
//                   </div>
//                 </div>
//               </div>
//             </div>
//             <Button
//               variant="ghost"
//               size="icon"
//               onClick={() => onRemoveUser(user.email)}
//               className="h-9 w-9 text-neutral-400 hover:text-red-500 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"
//             >
//               <Trash2 className="w-4 h-4" />
//             </Button>
//           </div>
//         ))}
//       </div>
//     </div>
//   );
// }
