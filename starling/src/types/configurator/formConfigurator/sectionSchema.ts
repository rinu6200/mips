import { QuestionSchema } from "./questionSchema";
import { ShowIfCondition } from "../showIfConditionSchema";

export interface SectionSchema {
  id: string;
  title: string;
  description?: string;
  questions: QuestionSchema[];
  subsections?: SectionSchema[];
  showIf?: ShowIfCondition[];
  visibilityMode?: "hidden" | "disabled";
}
