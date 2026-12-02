// import React, { useState, useEffect } from "react";
// import { ChevronRight } from "lucide-react";

// export interface Folder {
//   id: string;
//   name: string;
//   path: string;
// }

// interface FolderTreeViewProps {
//   onSelectFolder: (folderId: string, folderPath: string) => void;
// }

// // Mock API for folders
// const mockFoldersDb: Record<string, Folder[]> = {
//   "root": [
//     { id: "mips", name: "MIPS", path: "Top Level / MIPS" },
//     { id: "projects", name: "Projects", path: "Top Level / Projects" },
//   ],
//   "mips": [
//     { id: "hw", name: "Hardware", path: "Top Level / MIPS / Hardware" },
//     { id: "sw", name: "Software", path: "Top Level / MIPS / Software" },
//   ],
//   "hw": [
//     { id: "meta", name: "Meta", path: "Top Level / MIPS / Hardware / Meta" },
//     { id: "softcore", name: "SoftCore", path: "Top Level / MIPS / Hardware / SoftCore" },
//     { id: "hardcore", name: "HardCore", path: "Top Level / MIPS / Hardware / HardCore" },
//     { id: "probes", name: "Probes", path: "Top Level / MIPS / Hardware / Probes" },
//     { id: "te", name: "TE", path: "Top Level / MIPS / Hardware / TE" },
//   ],
//   "sw": [
//     { id: "tools", name: "Tools", path: "Top Level / MIPS / Software / Tools" },
//   ]
// };

// const getFolders = async (parentId: string): Promise<Folder[]> => {
//   return new Promise((resolve) => {
//     setTimeout(() => {
//       resolve([...(mockFoldersDb[parentId] || [])]);
//     }, 400); // simulate network delay
//   });
// };

// const addFolder = async (parentId: string, parentPath: string, name: string): Promise<void> => {
//   return new Promise((resolve) => {
//     setTimeout(() => {
//       const newId = name.toLowerCase().replace(/[^a-z0-9]/g, "-");
//       const newPath = `${parentPath} / ${name}`;
//       if (!mockFoldersDb[parentId]) mockFoldersDb[parentId] = [];
//       mockFoldersDb[parentId].push({ id: newId, name, path: newPath });
//       resolve();
//     }, 400);
//   });
// };

// export function FolderTreeView({ onSelectFolder }: FolderTreeViewProps) {
//   const [currentFolderId, setCurrentFolderId] = useState<string>("root");
//   const [currentFolderPath, setCurrentFolderPath] = useState<string>("Top Level");
//   const [currentFolderName, setCurrentFolderName] = useState<string>("Top Level");
//   const [folders, setFolders] = useState<Folder[]>([]);
//   const [loading, setLoading] = useState<boolean>(true);

//   // Add new folder state
//   const [isAddingMode, setIsAddingMode] = useState(false);
//   const [newFolderName, setNewFolderName] = useState("");
//   const [isSubmitting, setIsSubmitting] = useState(false);

//   const fetchCurrentFolders = async (id: string) => {
//     setLoading(true);
//     const data = await getFolders(id);
//     setFolders(data);
//     setLoading(false);
//   };

//   useEffect(() => {
//     fetchCurrentFolders(currentFolderId);
//   }, [currentFolderId]);

//   const handleMoveHere = (folder: Folder) => {
//     setCurrentFolderId(folder.id);
//     setCurrentFolderPath(folder.path);
//     setCurrentFolderName(folder.name);
//   };

//   const handleSelectCurrent = () => {
//     onSelectFolder(currentFolderId, currentFolderPath);
//   };

//   const handleBreadcrumbClick = (e: React.MouseEvent) => {
//     e.preventDefault();
//     // In a real app we would have full path history. Here we just go back to root for simplicity or implement history.
//     if (currentFolderId !== "root") {
//       setCurrentFolderId("root");
//       setCurrentFolderPath("Top Level");
//       setCurrentFolderName("Top Level");
//     }
//   };

//   const handleAddSubmit = async () => {
//     if (!newFolderName.trim()) return;
//     setIsSubmitting(true);
//     await addFolder(currentFolderId, currentFolderPath, newFolderName.trim());
//     await fetchCurrentFolders(currentFolderId);
//     setNewFolderName("");
//     setIsAddingMode(false);
//     setIsSubmitting(false);
//   };

//   const currentFolderDisplay = currentFolderName === "Top Level" ? "Top Level" : `"${currentFolderName}"`;

//   // Parse breadcrumb to make it clickable
//   const breadcrumbParts = currentFolderPath.split(" / ");

//   return (
//     <div className="flex flex-col w-full text-sm">
//       {/* Breadcrumb Header */}
//       <div className="px-4 py-3 border-b border-border bg-muted flex items-center font-medium">
//         {breadcrumbParts.map((part, idx) => (
//           <React.Fragment key={idx}>
//             {idx > 0 && <span className="mx-1.5 text-neutral-400">/</span>}
//             <span
//               className={`${idx === breadcrumbParts.length - 1 ? "text-neutral-900" : "text-brand-primary hover:opacity-90 cursor-pointer hover:underline"}`}
//               onClick={idx === 0 ? handleBreadcrumbClick : undefined}
//             >
//               {part}
//             </span>
//           </React.Fragment>
//         ))}
//       </div>

//       {/* List */}
//       <div className="max-h-64 overflow-y-auto">
//         {loading ? (
//           <div className="px-4 py-6 text-center text-neutral-500">Loading folders...</div>
//         ) : folders.length === 0 ? (
//           <div className="px-4 py-4 text-neutral-500 italic">No folders here.</div>
//         ) : (
//           folders.map((folder) => (
//             <div key={folder.id} className="border-b border-border last:border-b-0 px-4 py-3 flex items-center justify-between hover:bg-muted transition-colors">
//               <span className="font-medium text-neutral-800">{folder.name}</span>
//               <button
//                 onClick={() => handleMoveHere(folder)}
//                 className="flex items-center text-brand-primary hover:opacity-90 font-medium"
//               >
//                 Move Here <ChevronRight className="w-4 h-4 ml-1" />
//               </button>
//             </div>
//           ))
//         )}

//         {/* Inline input form */}
//         {isAddingMode && (
//           <div className="border-t border-border px-4 py-3 flex items-center bg-muted">
//             <input
//               type="text"
//               autoFocus
//               className="flex-1 border border-border rounded-md px-3 py-1.5 mr-3 text-sm focus:outline-none focus:ring-1 focus:ring-brand-primary focus:border-brand-primary"
//               placeholder="New folder name..."
//               value={newFolderName}
//               onChange={(e) => setNewFolderName(e.target.value)}
//               onKeyDown={(e) => {
//                 if (e.key === "Enter") handleAddSubmit();
//                 if (e.key === "Escape") setIsAddingMode(false);
//               }}
//               disabled={isSubmitting}
//             />
//             <button
//               onClick={handleAddSubmit}
//               disabled={isSubmitting || !newFolderName.trim()}
//               className="bg-brand-primary text-white px-3 py-1.5 rounded-md font-medium text-sm hover:opacity-90 disabled:opacity-50"
//             >
//               {isSubmitting ? "Adding..." : "Add"}
//             </button>
//             <button
//               onClick={() => setIsAddingMode(false)}
//               disabled={isSubmitting}
//               className="ml-2 text-neutral-500 hover:text-neutral-700 font-medium text-sm"
//             >
//               Cancel
//             </button>
//           </div>
//         )}
//       </div>

//       {/* Bottom Actions */}
//       <div className="px-4 py-3 border-t border-border bg-card flex items-center justify-between shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] z-10">
//         <button
//           onClick={() => setIsAddingMode(true)}
//           className="text-brand-primary hover:opacity-90 font-medium hover:underline focus:outline-none"
//         >
//           Add New Folder in {currentFolderDisplay}
//         </button>
//         <button
//           onClick={handleSelectCurrent}
//           className="text-brand-primary hover:opacity-90 font-medium hover:underline focus:outline-none"
//         >
//           Move in {currentFolderDisplay}
//         </button>
//       </div>
//     </div>
//   );
// }
