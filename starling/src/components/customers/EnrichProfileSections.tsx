// "use client";

// import React from "react";
// import { UseFormReturn, useFieldArray } from "react-hook-form";
// import { Info, Plus } from "lucide-react";
// import { Input } from "@/components/ui/input";
// import { Textarea } from "@/components/ui/textarea";
// import { Button } from "@/components/ui/button";
// import {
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
// import { EnrichProfileData } from "@/lib/schemas/customer";
// import { cn } from "@/lib/utils";

// interface SectionProps {
//   form: any;
// }

// export function MainEngagementSection({ form }: SectionProps) {
//   const contactOptions = ["Fernando Diaz", "Jane Doe", "John Smith"];

//   return (
//     <section>
//       <h2 className="text-2xl font-bold text-neutral-900 mb-8 flex items-center gap-2">
//         Main Engagement Contact <Info className="w-5 h-5 text-[#ccc] cursor-help" />
//       </h2>
//       <div className="space-y-8">
//         <FormField
//           control={form.control}
//           name="contactName"
//           render={({ field }) => (
//             <FormItem>
//               <FormLabel className="text-[15px]  text-neutral-800">Contact Name</FormLabel>
//               <Select onValueChange={field.onChange} defaultValue={field.value}>
//                 <FormControl>
//                   <SelectTrigger className="h-12 bg-card border-[#ccc] rounded-xl">
//                     <SelectValue placeholder="Select contact" />
//                   </SelectTrigger>
//                 </FormControl>
//                 <SelectContent>
//                   {contactOptions.map(opt => (
//                     <SelectItem key={opt} value={opt}>{opt}</SelectItem>
//                   ))}
//                 </SelectContent>
//               </Select>
//               <FormMessage />
//             </FormItem>
//           )}
//         />

//         <FormField
//           control={form.control}
//           name="telephoneNumber"
//           render={({ field }) => (
//             <FormItem>
//               <FormLabel className="text-[15px]  text-neutral-800">Telephone number</FormLabel>
//               <FormControl>
//                 <Input
//                   {...field}
//                   placeholder="e.g. (415) 882-7643"
//                   className="h-12 bg-card border-[#ccc] rounded-xl"
//                 />
//               </FormControl>
//               <FormMessage />
//             </FormItem>
//           )}
//         />

//         <FormField
//           control={form.control}
//           name="additionalDetail"
//           render={({ field }) => (
//             <FormItem>
//               <FormLabel className="text-[15px]  text-neutral-800 flex items-center gap-2">
//                 Additional detail <Info className="w-4 h-4 text-[#ccc] cursor-help" />
//               </FormLabel>
//               <FormControl>
//                 <Input
//                   {...field}
//                   placeholder="Additional information about the contact"
//                   className="h-12 bg-card border-[#ccc] rounded-xl p-4"
//                 />
//               </FormControl>
//               <FormMessage />
//             </FormItem>
//           )}
//         />
//       </div>
//     </section>
//   );
// }

// export function LocationSection({ form }: SectionProps) {
//   const { fields, append, remove } = useFieldArray({
//     control: form.control,
//     name: "addresses",
//   });

//   const currentAddress = form.watch("address");
//   const addresses = form.watch("addresses") || [];
//   const isLastAddressEmpty = addresses.length > 0
//     ? !addresses[addresses.length - 1]?.trim()
//     : !currentAddress?.trim();

//   return (
//     <section className="pt-8 mt-6">
//       <h2 className="text-2xl font-bold text-neutral-900 mb-8">Location</h2>
//       <div className="space-y-6">
//         <FormField
//           control={form.control}
//           name="address"
//           render={({ field }) => (
//             <FormItem>
//               <FormLabel className="text-[15px]  text-neutral-800">Address</FormLabel>
//               <div className="flex gap-2">
//                 <FormControl>
//                   <Input
//                     {...field}
//                     data-testid="address-input"
//                     placeholder="e.g. 3275 Sycamore Lane, Broomfield, CO, 80020"
//                     className="h-12 bg-card border-[#ccc] rounded-xl"
//                   />
//                 </FormControl>

//               </div>
//               <FormMessage />
//             </FormItem>
//           )}
//         />
//         {fields.map((field, index) => (
//           <FormField
//             key={field.id}
//             control={form.control}
//             name={`addresses.${index}`}
//             render={({ field }) => (
//               <FormItem>
//                 <FormLabel className="text-[15px] font-bold text-neutral-800">Address</FormLabel>
//                 <div className="flex gap-2">
//                   <FormControl>
//                     <Input
//                       {...field}
//                       data-testid="address-input"
//                       placeholder="e.g. 3275 Sycamore Lane, Broomfield, CO, 80020"
//                       className="h-12 bg-card border-[#ccc] rounded-xl"
//                     />
//                   </FormControl>
//                   {fields.length > 1 && (
//                     <Button
//                       type="button"
//                       variant="ghost"
//                       onClick={() => remove(index)}
//                       className="text-red-500 hover:text-red-700"
//                     >
//                       Remove
//                     </Button>
//                   )}
//                 </div>
//                 <FormMessage />
//               </FormItem>
//             )}
//           />
//         ))}

//         <div className="flex justify-end">
//           <Button
//             type="button"
//             variant="outline"
//             onClick={() => append("" as any)}
//             disabled={isLastAddressEmpty}
//             className={cn(
//               "rounded-lg font-bold text-[13px] h-10 px-4 transition-all duration-200",
//               isLastAddressEmpty
//                 ? "border-border bg-neutral-200 text-foreground cursor-not-allowed"
//                 : "bg-card border-border text-neutral-900 hover:bg-muted"
//             )}
//           >
//             Add another address
//           </Button>
//         </div>
//       </div>
//     </section>
//   );
// }
