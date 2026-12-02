// "use client";

// import React, { useState } from "react";
// import { useForm } from "react-hook-form";
// import { zodResolver } from "@hookform/resolvers/zod";
// import { Form } from "@/components/ui/form";
// import { EnrichProfileSchema, EnrichProfileData } from "@/lib/schemas/customer";
// import { EnrichProfileHeader } from "./EnrichProfileHeader";
// import { MainEngagementSection, LocationSection } from "./EnrichProfileSections";
// import { ManageProjectsSection } from "./ManageProjectsSection";
// import { useRouter } from "next/navigation";

// interface EnrichProfileFormProps {
//   customerId: string;
//   customerName: string;
// }

// export function EnrichProfileForm({ customerId, customerName }: EnrichProfileFormProps) {
//   const router = useRouter();
//   const [isSubmitting, setIsSubmitting] = useState(false);

//   const form = useForm<EnrichProfileData>({
//     resolver: zodResolver(EnrichProfileSchema),
//     defaultValues: {
//       contactName: "",
//       telephoneNumber: "",
//       additionalDetail: "",
//       address: "",
//       addresses: [],
//       projects: [],
//     },
//   });

//   const onSubmit = async (data: EnrichProfileData) => {
//     setIsSubmitting(true);
//     try {
//       // Mock API call
//       console.log("Enriching profile:", data);
//       await new Promise((resolve) => setTimeout(resolve, 1500));
//       router.push("/customers");
//     } catch (error) {
//       console.error("Error enriching profile:", error);
//     } finally {
//       setIsSubmitting(false);
//     }
//   };

//   return (
//     <div className="min-h-screen bg-[#f5f5f6]">
//       <EnrichProfileHeader
//         customerName={customerName}
//         onCancel={() => router.back()}
//         onSave={form.handleSubmit(onSubmit)}
//         isSubmitting={isSubmitting}
//       />

//       <div className="max-w-[1400px] mx-auto w-full px-8 py-12">
//         <Form {...form}>
//           <form className="grid grid-cols-1 lg:grid-cols-2 gap-24">
//             {/* Left Column */}
//             <div className="grid px-10">
//               <MainEngagementSection form={form} />
//               <LocationSection form={form} />
//             </div>

//             {/* Right Column */}
//             <div className="space-y-6 pr-10">
//               <h2 className="text-2xl font-bold text-neutral-900 mb-8">Manage Projects</h2>
//               <ManageProjectsSection form={form} />
//             </div>
//           </form>
//         </Form>
//       </div>
//     </div>
//   );
// }
