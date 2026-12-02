import { QuestionSchema } from "./questionSchema";
import { SectionSchema } from "./sectionSchema";

export interface FormSchema {
  id: string;
  name: string;
  version: string;
  description?: string;
  metadata?: Record<string, any>;
  sections: SectionSchema[];
  overrides?: Record<
    string,
    Partial<Pick<QuestionSchema, "options" | "showIf" | "label" | "validation">>
    >;
}