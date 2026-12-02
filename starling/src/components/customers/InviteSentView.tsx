// "use client";

// import React from "react";
// import { Check, Mail } from "lucide-react";
// import { Button } from "@/components/ui/button";

// interface InviteSentViewProps {
//   onReturnToList: () => void;
//   onEnrichProfile: () => void;
// }

// export function InviteSentView({ onReturnToList, onEnrichProfile }: InviteSentViewProps) {
//   return (
//     <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4 max-w-2xl mx-auto">
//       <div className="w-16 h-16 bg-pink-100 rounded-2xl flex items-center justify-center mb-6">
//         <div className="relative">
//           <Mail className="w-8 h-8 text-pink-600" />
//           <div className="absolute -top-1 -right-1 w-4 h-4 bg-pink-600 rounded-full flex items-center justify-center border-2 border-pink-100">
//             <Check className="w-2.5 h-2.5 text-white" />
//           </div>
//         </div>
//       </div>

//       <h2 className="text-3xl font-bold text-neutral-900 mb-4">Invites sent!</h2>

//       <p className="text-neutral-600 text-lg mb-8 leading-relaxed">
//         Users have been created and the invites are on their way. Want to keep going?
//         Add projects, location, and a main customer contact to enrich the customer profile
//         — or head back to the customer list.
//       </p>

//       <div className="flex flex-wrap items-center justify-center gap-4">
//         <Button
//           variant="outline"
//           onClick={onReturnToList}
//           className="px-3 py-3 h-auto text-base hover:bg-muted rounded-xl border-border text-foreground font-bold"
//         >
//           Return to Customer List
//         </Button>
//         <Button
//           onClick={onEnrichProfile}
//           className="px-3 py-3 h-auto text-base font-semibold bg-[#EC4899] hover:bg-[#D43D87] text-white rounded-xl shadow-lg shadow-pink-200"
//         >
//           Enrich Customer Profile
//         </Button>
//       </div>
//     </div>
//   );
// }
