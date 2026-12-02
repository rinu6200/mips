import { SocSchema } from "@/types/configurator/visualConfigurator/socSchema";
// Move to utils later
export type UiSubsystem = {
  id: string;
  name: string;
  ips: { id: string; name: string; disabled: boolean }[];
};

export function adaptSocToUi(schema: SocSchema): UiSubsystem[] {
  return (schema.subsystems ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    ips: s.ipList.map((ip) => ({
      id: ip.id,
      name: ip.name,
      disabled: ip.disabled ?? false,
    })),
  }));
}

