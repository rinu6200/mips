export interface CustomerMasterResponse {
  success: boolean;
  table: string;
  count: number;
  items: Record<string, any>[];
  error?: string;
}

export interface CustomerMasterItem extends Record<string, any> {
  id: string;
  accountID?: string;
  accountId?: string;
  AccountId?: string;
  AccountID?: string;
}
