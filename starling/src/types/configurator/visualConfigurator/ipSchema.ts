import { ShowIfCondition } from "../showIfConditionSchema";

export interface IpSchema {
  id: string;
  name: string;
  description?: string;
  showIf?: ShowIfCondition[];
  disabled?: boolean;
  configurationOptions?: Record<string, any>; 
  //view permissionS field
}