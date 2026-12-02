// "use client";

// import React, { useState, useRef, useEffect } from "react";
// import { MoreVertical, Edit, Shield, History, Activity, Pin } from "lucide-react";

// interface ProductRowMenuProps {
//   onManage: () => void;
// }

// export function ProductRowMenu({ onManage }: ProductRowMenuProps) {
//   const [isOpen, setIsOpen] = useState(false);
//   const menuRef = useRef<HTMLDivElement>(null);

//   useEffect(() => {
//     function handleClickOutside(event: MouseEvent) {
//       if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
//         setIsOpen(false);
//       }
//     }
//     if (isOpen) {
//       document.addEventListener("mousedown", handleClickOutside);
//     }
//     return () => {
//       document.removeEventListener("mousedown", handleClickOutside);
//     };
//   }, [isOpen]);

//   const menuItems = [
//     { label: "Edit", icon: Edit, onClick: () => { } },
//     { label: "Manage", icon: Shield, onClick: onManage },
//     { label: "History", icon: History, onClick: () => { } },
//     { label: "Activity", icon: Activity, onClick: () => { } },
//     { label: "Pin to Dashboard", icon: Pin, onClick: () => { } },
//   ];

//   return (
//     <div className="relative" ref={menuRef}>
//       <button
//         onClick={(e) => {
//           e.stopPropagation();
//           setIsOpen(!isOpen);
//         }}
//         className="p-1.5 text-neutral-800 hover:text-neutral-600 hover:bg-neutral-100 rounded-lg transition-colors"
//       >
//         <MoreVertical className="w-5 h-5" />
//       </button>

//       {isOpen && (
//         <div className="absolute right-0 mt-2 w-48 bg-card border border-border rounded-xl shadow-xl z-50 py-1 overflow-hidden">
//           {menuItems.map((item, index) => (
//             <button
//               key={index}
//               onClick={(e) => {
//                 e.stopPropagation();
//                 setIsOpen(false);
//                 item.onClick();
//               }}
//               className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-neutral-700 hover:bg-muted transition-colors text-left"
//             >
//               <item.icon className="w-4 h-4 text-neutral-400" />
//               <span>{item.label}</span>
//             </button>
//           ))}
//         </div>
//       )}
//     </div>
//   );
// }
