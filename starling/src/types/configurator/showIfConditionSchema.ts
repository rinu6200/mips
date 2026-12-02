export interface ShowIfCondition {
  field: string;
  condition?: ">" | "<" | "=" | "!=" | "in" | "notIn" | "exists";
  value?: any;
}