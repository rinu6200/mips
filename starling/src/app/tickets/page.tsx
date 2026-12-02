import { getServerSession } from "@/lib/auth-server";
import { TicketsView } from "@/components/tickets/TicketsView";

export default async function TicketsPage() {
  await getServerSession("/tickets");
  return <TicketsView />;
}