// "use client";

// import React, { useState } from "react";
// import { useForm } from "react-hook-form";
// import { zodResolver } from "@hookform/resolvers/zod";
// import { Info, HelpCircle } from "lucide-react";
// import { Button } from "@/components/ui/button";
// import { Input } from "@/components/ui/input";
// import { Textarea } from "@/components/ui/textarea";
// import {
//   Form,
//   FormControl,
//   FormField,
//   FormItem,
//   FormLabel,
//   FormMessage,
//   FormDescription,
// } from "@/components/ui/form";
// import {
//   Select,
//   SelectContent,
//   SelectItem,
//   SelectTrigger,
//   SelectValue,
// } from "@/components/ui/select";
// import { CustomerFormSchema, CustomerFormData, CustomerUser } from "@/lib/schemas/customer";
// import { CustomerUsersSection } from "./CustomerUsersSection";
// import { InviteSentView } from "./InviteSentView";
// import { useRouter } from "next/navigation";
// import axios from "axios";
// import { API_ENDPOINTS } from "@/config/api";

// export function CustomerForm() {
//   const router = useRouter();
//   const [isSubmitted, setIsSubmitted] = useState(false);
//   const [isSubmitting, setIsSubmitting] = useState(false);

//   const form = useForm<CustomerFormData>({
//     resolver: zodResolver(CustomerFormSchema),
//     defaultValues: {
//       name: "",
//       allowedIps: "",
//       about: "",
//       industry: "",
//       contact: "",
//       users: [],
//     },
//   });

//   const users = form.watch("users") || [];

//   const onSubmit = async (data: CustomerFormData) => {
//     setIsSubmitting(true);
//     try {
//       // Mock API call
//       console.log("Creating customer:", data);
//       await new Promise((resolve) => setTimeout(resolve, 1500));
//       setIsSubmitted(true);
//     } catch (error) {
//       console.error("Error creating customer:", error);
//     } finally {
//       setIsSubmitting(false);
//     }
//   };

//   const handleAddUser = (user: CustomerUser) => {
//     form.setValue("users", [...users, user]);
//   };

//   const handleRemoveUser = (email: string) => {
//     form.setValue("users", users.filter(u => u.email !== email));
//   };

//   const industryOptions = ["Education", "Technology", "Healthcare", "Finance", "Manufacturing"];
//   const contactOptions = ["Sam Grove", "Jane Doe", "John Smith", "Alice Johnson"];

//   if (isSubmitted) {
//     return (
//       <InviteSentView
//         onReturnToList={() => router.push("/customers")}
//         onEnrichProfile={() => router.push("/customers/1/enrich")}
//       />
//     );
//   }

//   return (
//     <div className="min-h-screen bg-[#f5f5f6]">
//       {/* Sticky Header */}
//       <header className="sticky top-0 z-30 bg-[#f5f5f6] px-8">
//         <div className="max-w-[1400px] mx-auto py-5 px-8">
//           <div className="h-20 bg-card border border-[#ECECED] shadow-[0px_4px_24px_0px_#0000000A] px-5 flex items-center justify-between rounded-[16px] transition-all duration-300">
//             <div className="flex items-center gap-4">
//               <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
//                 <path d="M6 6L16 16L6 26V6Z" fill="#E91E63" />
//                 <path d="M26 6L16 16L26 26V6Z" fill="#000000" />
//               </svg>
//               <div className="h-6 w-[1px] bg-neutral-200" />
//               <h1 className="text-xl font-bold text-neutral-900">Create Customer</h1>
//             </div>

//             <div className="flex items-center gap-3">
//               <Button
//                 variant="outline"
//                 onClick={() => router.back()}
//                 className="px-6 py-2 border-border text-foreground rounded-lg font-bold text-sm h-10"
//               >
//                 Cancel
//               </Button>
//               <Button
//                 onClick={form.handleSubmit(onSubmit)}
//                 disabled={isSubmitting}
//                 className="px-6 py-2 bg-[#EC4899] hover:bg-[#D43D87] text-white rounded-lg font-bold text-sm h-10 shadow-sm"
//               >
//                 {isSubmitting ? "Creating..." : users.length > 0 ? "Create & Send Invites" : "Create"}
//               </Button>
//             </div>
//           </div>
//         </div>
//       </header>

//       <div className="max-w-[1400px] mx-auto w-full px-8 py-12">
//         <Form {...form}>
//           <form className="grid grid-cols-1 lg:grid-cols-2 gap-16">
//             {/* Left Column: Customer Information */}
//             <div className="space-y-12 px-10">
//               <section>
//                 <h2 className="text-2xl font-bold text-neutral-900 mb-8">Customer Information</h2>
//                 <div className="space-y-8">
//                   <FormField
//                     control={form.control}
//                     name="name"
//                     render={({ field }) => (
//                       <FormItem>
//                         <FormLabel className="text-[15px]  text-neutral-800">
//                           Customer Name <span className="text-red-500">*</span>
//                         </FormLabel>
//                         <FormControl>
//                           <Input
//                             {...field}
//                             placeholder="e.g. Abacus Research"
//                             className="h-12 bg-card border-[#ccc] rounded-xl focus:ring-pink-500"
//                           />
//                         </FormControl>
//                         <div className="flex justify-between items-center text-[13px] text-neutral-400 font-medium">
//                           <span>{field.value.length}/120 characters</span>
//                         </div>
//                         <FormMessage />
//                       </FormItem>
//                     )}
//                   />

//                   <FormField
//                     control={form.control}
//                     name="allowedIps"
//                     render={({ field }) => (
//                       <FormItem>
//                         <FormLabel className="text-[15px]  text-neutral-800 flex items-center gap-2">
//                           Allowed IP Addresses <HelpCircle className="w-4 h-4 text-neutral-400" />
//                         </FormLabel>
//                         <FormControl>
//                           <Input
//                             {...field}
//                             placeholder="Comma separated IP addresses"
//                             className="h-12 bg-card border-[#ccc] rounded-xl focus:ring-pink-500"
//                           />
//                         </FormControl>
//                         <FormMessage />
//                       </FormItem>
//                     )}
//                   />

//                   <FormField
//                     control={form.control}
//                     name="about"
//                     render={({ field }) => (
//                       <FormItem>
//                         <FormLabel className="text-[15px]  text-neutral-800">About Customer</FormLabel>
//                         <FormControl>
//                           <Textarea
//                             {...field}
//                             placeholder="Description about the customer"
//                             className="min-h-[140px] bg-card border-[#ccc] rounded-xl focus:ring-pink-500 resize-none p-4"
//                           />
//                         </FormControl>
//                         <FormMessage />
//                       </FormItem>
//                     )}
//                   />

//                   <FormField
//                     control={form.control}
//                     name="industry"
//                     render={({ field }) => (
//                       <FormItem>
//                         <FormLabel className="text-[15px]  text-neutral-800">Industry</FormLabel>
//                         <Select onValueChange={field.onChange} defaultValue={field.value}>
//                           <FormControl>
//                             <SelectTrigger className="h-12 bg-card border-[#ccc] rounded-xl focus:ring-pink-500">
//                               <SelectValue placeholder="Select industry" />
//                             </SelectTrigger>
//                           </FormControl>
//                           <SelectContent>
//                             {industryOptions.map(opt => (
//                               <SelectItem key={opt} value={opt}>{opt}</SelectItem>
//                             ))}
//                           </SelectContent>
//                         </Select>
//                         <FormMessage />
//                       </FormItem>
//                     )}
//                   />
//                 </div>
//               </section>


//               <section>
//                 <h2 className="text-2xl font-bold text-neutral-900 mb-8">Customer Field Contact</h2>
//                 <FormField
//                   control={form.control}
//                   name="contact"
//                   render={({ field }) => (
//                     <FormItem>
//                       <FormLabel className="text-[15px]  text-neutral-800 flex items-center gap-2">
//                         Contact <HelpCircle className="w-4 h-4 text-neutral-400" />
//                       </FormLabel>
//                       <Select onValueChange={field.onChange} defaultValue={field.value}>
//                         <FormControl>
//                           <SelectTrigger className="h-12 bg-card border-[#ccc] rounded-xl focus:ring-pink-500">
//                             <SelectValue placeholder="Select MIPS employee" />
//                           </SelectTrigger>
//                         </FormControl>
//                         <SelectContent side="top">
//                           {contactOptions.map(opt => (
//                             <SelectItem key={opt} value={opt}>{opt}</SelectItem>
//                           ))}
//                         </SelectContent>
//                       </Select>
//                       <FormMessage />
//                     </FormItem>
//                   )}
//                 />
//               </section>
//             </div>

//             {/* Right Column: Customer Users */}
//             <div className="space-y-8 pr-10">
//               <h2 className="text-2xl font-bold text-neutral-900">Customer Users (optional)</h2>
//               <CustomerUsersSection
//                 users={users}
//                 onAddUser={handleAddUser}
//                 onRemoveUser={handleRemoveUser}
//               />
//             </div>
//           </form>
//         </Form>
//       </div>
//     </div>
//   );
// }
