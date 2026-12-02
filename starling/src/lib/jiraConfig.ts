// helper function to get jira config for server side components
import { cookies } from "next/headers";
import { JiraConfig } from "@/types/ticket";
import { buildSessionCookieHeader } from "@/lib/session-cookies";

export async function getJiraConfig(): Promise<JiraConfig | null> {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("user_session");

    if (!sessionCookie) {
        return null;
    }

    const backendUrl =
        process.env.NEXT_PUBLIC_API_URL ||
        "https://api.dev.starling.mips.com";

    try {
        const response = await fetch(
            `${ backendUrl }/api/jira/config`,
            {
                method: "GET",
                headers: {
                    Cookie: buildSessionCookieHeader(cookieStore),
                },
                cache: "no-store",
            },
        );

        if (!response.ok) {
            return null;
        }

        return await response.json();
    } catch (error) {
        console.error("Failed to fetch Jira config:", error);
        return null;
    }
}
