import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";
import API_BASE_URL from "@/config/api";
import { clearSessionCache } from "@/hooks/useUserSession";
import { buildCiamLogoutUrl } from "@/lib/ciam";
import { logoutIpdbMsal } from "@/utils/configurator/ppa/acquireIpdbToken";

type LogoutPortalOptions = {
  instance: IPublicClientApplication;
  accounts: AccountInfo[];
  email?: string;
};

export async function logoutPortal({
  instance,
  accounts,
  email,
}: LogoutPortalOptions): Promise<"redirecting" | "complete"> {
  let authorityHost = "";
  try {
    authorityHost = new URL(instance.getConfiguration().auth.authority).hostname;
  } catch {
    authorityHost = "";
  }
  const account = accounts.find((a) => a.environment === authorityHost);
  const activeEmail = account?.username || email;

  const response = await fetch(`${API_BASE_URL}/api/auth/session`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!response.ok) {
    throw new Error(`Backend logout failed (${response.status})`);
  }
  try {
    sessionStorage.removeItem("impersonated_user_id");
  } catch (error) {
    console.warn("Failed to clear impersonation indicator:", error);
  }
  clearSessionCache();
  await logoutIpdbMsal();

  if (account) {
    try {
      await instance.logoutRedirect({
        account,
        logoutHint: activeEmail,
        postLogoutRedirectUri: `${window.location.origin}/login`,
      });
      return "redirecting";
    } catch {
      // e.g. leftover PPA account with a mismatched authority
    }
  }

  const ciamLogoutUrl = buildCiamLogoutUrl("/login", activeEmail);
  if (ciamLogoutUrl) {
    window.location.assign(ciamLogoutUrl);
    return "redirecting";
  }

  return "complete";
}
