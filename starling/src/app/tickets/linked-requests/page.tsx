import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth-server";
import { isCustomerAccount } from "@/lib/accountRole";
import { LinkedRequestsView } from "@/components/tickets/LinkedRequestsView";
import { buildSessionCookieHeader } from "@/lib/session-cookies";

export default async function LinkedRequestsPage() {
  const session = await getServerSession("/tickets/linked-requests");

  // Route restriction for customer accounts:
  // Customers only have access to linked requests if they have active site IDs (My Site Id Requests).
  // A customer without site IDs (or navigating directly without permission) is redirected to /tickets.
  if (isCustomerAccount(session.accountType)) {
    const cookieStore = await cookies();
    const backendUrl = process.env.NEXT_PUBLIC_API_URL || "https://api.dev.starling.mips.com";

    try {
      const res = await fetch(`${backendUrl}/api/jira/user/site-ids`, {
        headers: {
          Cookie: buildSessionCookieHeader(cookieStore),
        },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (!data.success || !Array.isArray(data.site_ids) || data.site_ids.length === 0) {
          redirect("/tickets");
        }
      } else {
        redirect("/tickets");
      }
    } catch (e: any) {
      if (e?.digest?.startsWith("NEXT_REDIRECT")) {
        throw e;
      }
      redirect("/tickets");
    }
  }

  return <LinkedRequestsView />;
}
