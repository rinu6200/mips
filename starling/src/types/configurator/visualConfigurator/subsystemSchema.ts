import { ShowIfCondition } from "../showIfConditionSchema";
import { IpSchema } from "./ipSchema";

export interface SubsystemSchema {
  id: string;
  name: string;
  description?: string;
  showIf?: ShowIfCondition[];
  ipList: IpSchema[];
  // visibilityMode?: "hidden" | "disabled";
}