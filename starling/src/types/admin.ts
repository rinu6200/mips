export interface ProductTableDataType {
  partId: string;
  name: string;
}

export interface ArtifactoryPermissionResponseType {
  groupId: string;
  existingPermission: PermissionDataType;
  product_table:ProductTableDataType[]
  message: string;
}

export interface ExistingPermissionResponseType {
  success: boolean;
  status_code: number;
  data: PermissionDataType;
  message: string | null;
}

export interface PermissionDataType {
  name: string;
  includesPattern: string;
  excludesPattern: string;
  repositories: string[];
  principals: PrincipalsType;
  errors?:{message: string, status: number}[]
}




export interface PrincipalsType {
  groups: Record<string, string[]>;
}