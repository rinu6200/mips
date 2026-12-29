import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth-server";
import { isFullAccessAgentAccount, isReadOnlyAgentAccount } from "@/lib/accountRole";
import CreateTicketClient from "@/components/tickets/CreateTicketClient";
import EvalRequestEntry from "@/components/tickets/evaluation/EvalRequestEntry";
import CreateGFEvalTicketClient from "@/components/tickets/CreateGFEvalTicketClient";
import CreateTrainingTicketClient from "@/components/tickets/CreateTrainingTicketClient";
import type { Metadata } from 'next';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  if (params?.type === "eval") {
    return { title: "Atlas Portal Create Eval Request" };
  }
  if (params?.type === "training") {
    return { title: "Atlas Portal Create On-Line Training Request" };
  }
  if (params?.type === "gf-eval" || params?.type === "gf_eval") {
    return { title: "Atlas Portal Create GF-initiated Eval Request" };
  }
  return { title: "Atlas Portal Create Support Request" };
}

const BACKEND_URL = process.env.NEXT_PUBLIC_API_URL || "https://api.dev.starling.mips.com";

interface AccountTypeData {
  accountId: string;
  userCategory: string;
}

async function fetchAccountTypeData(
  sessionCookieValue: string,
  email: string
): Promise<AccountTypeData | null> {
  try {
    const res = await fetch(
      `${BACKEND_URL}/api/jira/account-type?email=${encodeURIComponent(email)}`,
      {
        method: "GET",
        headers: { Cookie: `user_session=${sessionCookieValue}` },
        cache: "no-store",
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return {
      accountId: data.accountId || data.account_id || "",
      userCategory: (
        data.userCategory ||
        data.user_category ||
        data.account_type ||
        data.type ||
        "external"
      ).toLowerCase(),
    };
  } catch {
    return null;
  }
}

/* istanbul ignore next */
async function checkGFEvalAccess(sessionCookieValue: string, email: string): Promise<boolean> {
  const data = await fetchAccountTypeData(sessionCookieValue, email);
  if (!data) return false;
  return ["internal", "staff", "agent", "atlassian"].includes(data.userCategory);
}

interface SupportAccessResult {
  allowed: boolean;
  reason?: string;
}

async function checkSupportAccess(
  sessionCookieValue: string,
  email: string,
  isFullAccessAgent: boolean
): Promise<SupportAccessResult> {
  /**
   * Rules:
   *   - Full-access agents → always allowed (no org check needed)
   *   - Customers          → must have a Jira accountId AND belong to ≥1 org
   */
  try {
    const cookieHeader = `user_session=${sessionCookieValue}`;

    // 1. Full-access agents are always allowed (from session, no Jira lookup needed)
    if (isFullAccessAgent) {
      return { allowed: true };
    }

    // 2. Fetch accountId from Jira (shared helper)
    const typeData = await fetchAccountTypeData(sessionCookieValue, email);
    if (!typeData) return { allowed: false, reason: "account_type_fetch_failed" };

    const { accountId } = typeData;

    if (!accountId) {
      return { allowed: false, reason: "no_jira_account" };
    }

    const orgRes = await fetch(
      `${BACKEND_URL}/api/jira/user/${encodeURIComponent(accountId)}/organizations/lookup`,
      { method: "GET", headers: { Cookie: cookieHeader }, cache: "no-store" }
    );
    if (!orgRes.ok) return { allowed: false, reason: "org_fetch_failed" };

    const orgData = await orgRes.json();
    const orgArray: any[] =
      orgData.organizationIds ||
      orgData.organizations ||
      orgData.values ||
      (Array.isArray(orgData) ? orgData : []);

    if (orgArray.length === 0) {
      return { allowed: false, reason: "no_organization" };
    }

    return { allowed: true };
  } catch {
    return { allowed: false, reason: "unexpected_error" };
  }
}

export default async function CreateTicketPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; amend?: string }>;
}) {
  const session = await getServerSession("/tickets/new");
  const params = await searchParams;
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get("user_session");
  const sessionCookieValue = sessionCookie?.value ?? "";

  const impersonateCookie = cookieStore.get("impersonate");
  const isImpersonating = Boolean((session as any).isImpersonating || impersonateCookie?.value);
  if (isImpersonating || isReadOnlyAgentAccount(session.accountType)) {
    redirect("/unauthorized?reason=submit_request");
  }

  const SHOW_GF_EVAL = false; // Set to true to re-enable anytime
  if (params?.type === "gf-eval" || params?.type === "gf_eval") {
    /* istanbul ignore next */
    if (!SHOW_GF_EVAL) {
      redirect("/unauthorized?reason=submit_request");
    }
    /* istanbul ignore next */
    const isAgent = await checkGFEvalAccess(sessionCookieValue, session.email);
    /* istanbul ignore next */
    if (!isAgent) {
      redirect("/unauthorized?reason=submit_request");
    }
    /* istanbul ignore next */
    return <CreateGFEvalTicketClient />;
  }

  if (params?.type === "eval") {
    const hasEntraGroups = Array.isArray(session.groups) && session.groups.length > 0;

    if (!hasEntraGroups) {
      redirect("/unauthorized?reason=submit_request");
    }

    const amendTicketKey = params?.amend && /^[A-Z][A-Z0-9_]*-\d+$/.test(params.amend) ? params.amend : undefined;
    return <EvalRequestEntry amendTicketKey={amendTicketKey} />;
  }

  if (params?.type === "training") {
    const hasEntraGroups = Array.isArray(session.groups) && session.groups.length > 0;

    if (!hasEntraGroups) {
      redirect("/unauthorized?reason=submit_request");
    }

    return <CreateTrainingTicketClient />;
  }

  // Support ticket guard:
  //   - Full-access agents → always allowed
  //   - Customers          → must have a Jira account AND belong to ≥1 organization
  const { allowed } = await checkSupportAccess(sessionCookieValue, session.email, isFullAccessAgentAccount(session.accountType));
  if (!allowed) {
    redirect("/unauthorized?reason=submit_request");
  }

  return <CreateTicketClient />;
}
