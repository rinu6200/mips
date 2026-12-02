
export interface TokenCreatedModalProps {
  isOpen: boolean;
  token: TokenDetails | null;
  isCreating?: boolean;
  onCreateToken: (tokenName: string) => void;
  onClose: () => void;
}

export interface TokenDetails {
  access_token: string;
  token_id?: string;
  subject?: string;
  description?: string;
  scope?: string;
  expires_in?: number;
  issued_at?: string;
  expires_at?: string;
  refreshable?: boolean;
}

export interface ArtifactoryDataTableColumnType {
  id: string;
  token_id: string;
  token_name: string;
  createdAt: string;
  expires_at: string;
  scope: string;
  created_by: string;
  status?: "Active" | "Expired";
}

export type ArtifactoryTokenTypeResponse = {
  tokens: ArtifactoryDataTableColumnType[];
  total: number;
}

export type ArtifactoryTokenType = {
  id: string;
  token_id: string;
  subject: string;
  expiry: number;
  issued_at: number;
  issuer: string;
  audience: string;
  description: string;
  refreshable: boolean;
  scope: string;
  last_used: number;
};

export interface ArtifactoryTokenTypeTableProps {
  data: ArtifactoryDataTableColumnType[];
  sortConfig: { key: keyof ArtifactoryDataTableColumnType; direction: "asc" | "desc" } | null;
  onSort: (key: keyof ArtifactoryDataTableColumnType) => void;
  selectedIds: string[];
  onSelectRow: (id: string) => void;
  onSelectAll: () => void;
  pagination?: {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    itemsPerPage: number;
    setPage: (page: number) => void;
    setItemsPerPage: (count: number) => void;
  };
}

