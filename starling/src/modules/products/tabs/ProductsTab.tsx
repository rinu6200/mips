// "use client";

// import React, { useState, useMemo } from "react";
// import { useRouter } from "next/navigation";
// import { MOCK_PRODUCTS, Product } from "../mockData";
// import { ProductsToolbar } from "../components/ProductsToolbar";
// import { ProductsTable } from "../components/ProductsTable";
// import { ProductsPagination } from "../components/ProductsPagination";

// export function ProductsTab() {
//   const router = useRouter();
//   const [searchQuery, setSearchQuery] = useState("");
//   const [selectedCatalog, setSelectedCatalog] = useState("IP Catalog");
//   const [selectedIds, setSelectedIds] = useState<string[]>([]);
//   const [currentPage, setCurrentPage] = useState(1);
//   const [itemsPerPage, setItemsPerPage] = useState(10);
//   const [sortConfig, setSortConfig] = useState<{
//     key: keyof Product;
//     direction: "asc" | "desc";
//   } | null>(null);

//   // Filtering
//   const filteredProducts = useMemo(() => {
//     let result = [...MOCK_PRODUCTS];

//     if (searchQuery) {
//       const query = searchQuery.toLowerCase();
//       result = result.filter(
//         (p) =>
//           p.name.toLowerCase().includes(query) ||
//           p.id.toLowerCase().includes(query) ||
//           p.status.toLowerCase().includes(query)
//       );
//     }

//     // Catalog filtering logic could be added here
    
//     if (sortConfig) {
//       result.sort((a, b) => {
//         const aVal = a[sortConfig.key];
//         const bVal = b[sortConfig.key];
//         if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
//         if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
//         return 0;
//       });
//     }

//     return result;
//   }, [searchQuery, sortConfig]);

//   // Pagination
//   const totalPages = Math.ceil(filteredProducts.length / itemsPerPage);
//   const paginatedProducts = useMemo(() => {
//     const start = (currentPage - 1) * itemsPerPage;
//     return filteredProducts.slice(start, start + itemsPerPage);
//   }, [filteredProducts, currentPage, itemsPerPage]);

//   const handleSelectRow = (id: string) => {
//     setSelectedIds((prev) =>
//       prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
//     );
//   };

//   const handleSelectAll = () => {
//     if (selectedIds.length === paginatedProducts.length) {
//       setSelectedIds([]);
//     } else {
//       setSelectedIds(paginatedProducts.map((p) => p.id));
//     }
//   };

//   const handleSort = (key: keyof Product) => {
//     setSortConfig((prev) => {
//       if (prev?.key === key) {
//         return {
//           key,
//           direction: prev.direction === "asc" ? "desc" : "asc",
//         };
//       }
//       return { key, direction: "asc" };
//     });
//   };

//   const handleNavigateToDetails = (id: string) => {
//     // Navigate to product details page (UI to be created later)
//     router.push(`/products/${id}`);
//   };

//   return (
//     <div className="flex flex-col">
//       <ProductsToolbar
//         searchQuery={searchQuery}
//         setSearchQuery={(q) => {
//           setSearchQuery(q);
//           setCurrentPage(1);
//         }}
//         selectedCatalog={selectedCatalog}
//         setSelectedCatalog={setSelectedCatalog}
//       />

//       <ProductsTable
//         products={paginatedProducts}
//         selectedIds={selectedIds}
//         onSelectRow={handleSelectRow}
//         onSelectAll={handleSelectAll}
//         onManage={handleNavigateToDetails}
//         sortConfig={sortConfig}
//         onSort={handleSort}
//       />

//       <ProductsPagination
//         currentPage={currentPage}
//         totalPages={totalPages}
//         totalItems={filteredProducts.length}
//         itemsPerPage={itemsPerPage}
//         setPage={setCurrentPage}
//         setItemsPerPage={(count) => {
//           setItemsPerPage(count);
//           setCurrentPage(1);
//         }}
//       />
//     </div>
//   );
// }
