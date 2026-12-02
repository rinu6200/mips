import React from "react";
import { ProductTableDataType } from "@/types/admin";
import { X } from "lucide-react";

interface PathModalProps {
  open: boolean;
  onClose: () => void;
  paths: string[];
  productTableData:ProductTableDataType[];
}


interface ProductTableProps {
  productTable: ProductTableDataType[];
}

const ProductTable: React.FC<ProductTableProps> = ({ productTable }) => {
  return (
    <div className="max-h-80 overflow-y-auto border border-border rounded-lg">
      <table className="min-w-full">
        <thead className="sticky top-0 bg-muted z-10">
          <tr>
            <th className="px-4 py-2 text-left text-sm font-semibold text-foreground">
              Part ID
            </th>
            <th className="px-4 py-2 text-left text-sm font-semibold">
              Name
            </th>
          </tr>
        </thead>

        <tbody className="bg-card">
          {productTable.length > 0 ? (
            productTable.map((product) => (
              <tr
                key={product.partId}
                className="border-t border-border hover:bg-muted"
              >
                <td className="px-4 py-2 text-sm text-foreground">{product.partId}</td>
                <td className="px-4 py-2 text-sm">{product.name}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td
                colSpan={2}
                className="px-4 py-6 text-center text-sm text-muted-foreground"
              >
                No products found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};


export default function PathModal({
  open,
  onClose,
  paths,
  productTableData,
}: PathModalProps) {
  if (!open) return null;
  
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-border bg-card text-foreground shadow-XL">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4 flex-shrink-0">
          <h2 className="text-lg font-semibold text-foreground">Folder Paths</h2>

          <button
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <ProductTable productTable={productTableData} />
        <div className="max-h-96 overflow-y-auto p-6">
          {paths.length === 0 ? (
            <p className="text-sm text-muted-foreground">No paths found.</p>
          ) : (
            <ul className="space-y-2">
              {paths.map((path, index) => (
                <li
                  key={index}
                  className="rounded-md border border-border bg-card px-3 py-2 font-mono text-foreground text-sm break-all"
                >
                  {path}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}




