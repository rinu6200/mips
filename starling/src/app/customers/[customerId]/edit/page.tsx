export default function Page() {
    return null;
}
// import { CustomerEditForm } from "@/components/customers/CustomerEditForm";
// import React from "react";

// export default async function EditCustomerPage({
//   params
// }: {
//   params: Promise<{ customerId: string }>
// }) {
//   const { customerId } = await params;

//   // In a real app, this data would be fetched from an API using the customerId
//   // For now, we pass a placeholder or null if not found
//   const customerData = null;

//   if (!customerData) {
//     return (
//       <div className="flex items-center justify-center min-h-screen">
//         <p className="text-neutral-500">Loading customer data or customer not found...</p>
//       </div>
//     );
//   }

//   return <CustomerEditForm customerData={customerData} />;
// }
