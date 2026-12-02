import { SubsystemSchema } from "./subsystemSchema";

//System on Chip Schema
export interface SocSchema {
  id: string;
  name: string;
  description?: string;
  subsystems: SubsystemSchema[] | null;
}
