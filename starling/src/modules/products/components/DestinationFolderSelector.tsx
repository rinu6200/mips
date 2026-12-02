// import React, { useState, useRef, useEffect } from "react";
// import { FolderTreeView } from "./FolderTreeView";
// import { ChevronDown } from "lucide-react";

// interface DestinationFolderSelectorProps {
//   value: string; // The folder path
//   onChange: (folderId: string, folderPath: string) => void;
//   error?: string;
// }

// export function DestinationFolderSelector({ value, onChange, error }: DestinationFolderSelectorProps) {
//   const [isOpen, setIsOpen] = useState(false);
//   const containerRef = useRef<HTMLDivElement>(null);

//   useEffect(() => {
//     function handleClickOutside(event: MouseEvent) {
//       if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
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

//   const handleSelectFolder = (folderId: string, folderPath: string) => {
//     onChange(folderId, folderPath);
//     setIsOpen(false);
//   };

//   return (
//     <div className="relative w-full" ref={containerRef}>
//       <button
//         type="button"
//         onClick={() => setIsOpen(!isOpen)}
//         className={`w-full bg-card border ${error ? 'border-red-500' : 'border-border'} rounded-md px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-pink-500 flex items-center justify-between transition-colors`}
//       >
//         <span className={value ? "text-neutral-900 truncate" : "text-neutral-500"}>
//           {value || "Select destination folder..."}
//         </span>
//         <ChevronDown className={`w-4 h-4 text-neutral-500 transition-transform ${isOpen ? "rotate-180" : ""}`} />
//       </button>

//       {isOpen && (
//         <div className="absolute top-full left-0 w-[500px] max-w-[90vw] mt-2 bg-card border border-border rounded-xl shadow-xl z-50 overflow-hidden outline-none">
//           <FolderTreeView onSelectFolder={handleSelectFolder} />
//         </div>
//       )}
//       {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
//     </div>
//   );
// }
