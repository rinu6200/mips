// "use client";

// import React, { useState, useEffect } from "react";
// import { useForm } from "react-hook-form";
// import { zodResolver } from "@hookform/resolvers/zod";
// import { HelpCircle, Info } from "lucide-react";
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
// } from "@/components/ui/form";
// import {
//   Select,
//   SelectContent,
//   SelectItem,
//   SelectTrigger,
//   SelectValue,
// } from "@/components/ui/select";
// import { CustomerEditSchema, CustomerEditData } from "@/lib/schemas/customer";
// import { MainEngagementSection, LocationSection } from "./EnrichProfileSections";
// import { useRouter } from "next/navigation";
// import { cn } from "@/lib/utils";

// interface CustomerEditFormProps {
//   customerData: CustomerEditData & { id: string };
// }

// export function CustomerEditForm({ customerData }: CustomerEditFormProps) {
//   const router = useRouter();
//   const [isSubmitting, setIsSubmitting] = useState(false);

//   const form = useForm<CustomerEditData>({
//     resolver: zodResolver(CustomerEditSchema),
//     defaultValues: {
//       name: customerData.name || "",
//       allowedIps: customerData.allowedIps || "",
//       about: customerData.about || "",
//       industry: customerData.industry || "",
//       contact: customerData.contact || "",
//       address: customerData.address || "",
//       addresses: customerData.addresses || [],
//       contactName: customerData.contactName || "",
//       telephoneNumber: customerData.telephoneNumber || "",
//       additionalDetail: customerData.additionalDetail || "",
//     },
//   });

//   const { isDirty } = form.formState;

//   const onSubmit = async (data: CustomerEditData) => {
//     setIsSubmitting(true);
//     try {
//       // Mock API call - in a real app, this would be axios.patch(`/api/customers/${customerData.id}`, data)
//       console.log("Updating customer:", data);
//       await new Promise((resolve) => setTimeout(resolve, 1500));
//       router.push("/customers");
//     } catch (error) {
//       console.error("Error updating customer:", error);
//     } finally {
//       setIsSubmitting(false);
//     }
//   };

//   const industryOptions = ["Education", "Technology", "Healthcare", "Finance", "Manufacturing"];
//   const contactOptions = ["Sam Grove", "Jane Doe", "John Smith", "Alice Johnson"];

//   return (
//     <div className="min-h-screen bg-[#f5f5f6]">
//       {/* Sticky Header */}
//       <header className="sticky top-0 z-30 bg-[#f5f5f6] py-5 px-8">
//         <div className="max-w-[1400px] mx-auto px-5">
//           <div className="h-20 bg-card border border-[#ECECED] shadow-[0px_4px_24px_0px_#0000000A] px-5 flex items-center justify-between rounded-[16px]">
//             <div className="flex items-center gap-4">
//               <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
//                 <path d="M6 6L16 16L6 26V6Z" fill="#E91E63" />
//                 <path d="M26 6L16 16L26 26V6Z" fill="#000000" />
//               </svg>
//               <div className="h-6 w-[1px] bg-neutral-200" />
//               <div className="flex flex-col">
//                 <h1 className="text-lg font-bold text-neutral-900 leading-tight">Edit Customer</h1>
//                 <p className="text-sm text-neutral-500">{customerData.name}</p>
//               </div>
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
//                 disabled={!isDirty || isSubmitting}
//                 className={cn(
//                   "px-6 py-2 rounded-lg font-bold text-sm h-10 shadow-sm transition-all duration-200",
//                   isDirty
//                     ? "bg-[#E91E63] hover:bg-[#D81B60] text-white"
//                     : "cursor-not-allowed h-10 bg-pink-500 hover:bg-pink-600 text-white rounded-xl disabled:text-foreground disabled:bg-[#ccc] py-2"
//                 )}
//               >
//                 {isSubmitting ? "Saving..." : "Save Updates"}
//               </Button>
//             </div>
//           </div>
//         </div>
//       </header>

//       <div className="max-w-[1400px] mx-auto w-full px-8 py-12">
//         <Form {...form}>
//           <form className="grid grid-cols-1 lg:grid-cols-2 gap-24">
//             {/* Left Column */}
//             <div className="space-y-12 px-10">
//               <section>
//                 <h2 className="text-2xl font-bold text-neutral-900 mb-8">Customer Information</h2>
//                 <div className="space-y-8">
//                   <FormField
//                     control={form.control}
//                     name="name"
//                     render={({ field }) => (
//                       <FormItem>
//                         <FormLabel className="text-[15px] text-neutral-800">
//                           Customer Name <span className="text-red-500">*</span>
//                         </FormLabel>
//                         <FormControl>
//                           <Input
//                             {...field}
//                             placeholder="e.g. Aachen University Ltd"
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
//                         <FormLabel className="text-[15px] text-neutral-800 flex items-center gap-2">
//                           Allowed IP Addresses <Info className="w-4 h-4 text-[#ccc]" />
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
//                         <FormLabel className="text-[15px] text-neutral-800">About Customer</FormLabel>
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
//                         <FormLabel className="text-[15px] text-neutral-800">Industry</FormLabel>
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

//               <LocationSection form={form} />
//             </div>

//             {/* Right Column */}
//             <div className="space-y-12 pr-10">
//               <section>
//                 <h2 className="text-2xl font-bold text-neutral-900 mb-8 flex items-center gap-2">
//                   Customer Field Contact <Info className="w-5 h-5 text-[#ccc]" />
//                 </h2>
//                 <FormField
//                   control={form.control}
//                   name="contact"
//                   render={({ field }) => (
//                     <FormItem>
//                       <FormLabel className="text-[15px] text-neutral-800">Contact</FormLabel>
//                       <Select onValueChange={field.onChange} defaultValue={field.value}>
//                         <FormControl>
//                           <SelectTrigger className="h-12 bg-card border-[#ccc] rounded-xl focus:ring-pink-500">
//                             <SelectValue placeholder="Select contact" />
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

//               <MainEngagementSection form={form} />
//             </div>
//           </form>
//         </Form>
//       </div>
//     </div>
//   );
// }
