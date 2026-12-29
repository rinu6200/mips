import { NextRequest, NextResponse } from "next/server";
import { getClientIP } from "@/utils/security";

const FIELDS = "city,regionName,country,countryCode,status";
const isLoopback = (ip: string) => !ip || ip === "unknown" || ip === "::1" || ip === "127.0.0.1" || ip === "::ffff:127.0.0.1";

const DEV_GEOLOCATION_OVERRIDES: Record<string, { countryCode: string; country: string }> = {
    US: { countryCode: "US", country: "United States" },
};

// Local development only (`next dev`). Deployed builds always run with NODE_ENV=production,
// so this can never activate in staging or production.
function devGeolocationOverride() {
    if (process.env.NODE_ENV !== "development") return null;
    const configured = (process.env.EVAL_DEV_GEOLOCATION_COUNTRY || "").trim().toUpperCase();
    if (!configured) return null;

    const override = DEV_GEOLOCATION_OVERRIDES[configured];
    if (!override) {
        console.warn(`[api/ip] Ignoring unsupported EVAL_DEV_GEOLOCATION_COUNTRY="${configured}"; using real IP geolocation.`);
        return null;
    }
    console.info(`[api/ip] DEV ONLY: IP geolocation override active (EVAL_DEV_GEOLOCATION_COUNTRY=${configured}).`);
    return { ...override, location: "Development test override", status: "success" as const };
}

export async function GET(request: NextRequest) {
    const override = devGeolocationOverride();
    if (override) return NextResponse.json(override);

    const ip = getClientIP(request);
    const isDev = process.env.NODE_ENV !== "production";

    // Loopback has no public location; in development ip-api resolves the caller's own public IP.
    const lookupTarget = isLoopback(ip) ? (isDev ? "" : null) : ip;
    if (lookupTarget === null) {
        return NextResponse.json({ location: "" });
    }

    try {
        const res = await fetch(
            `http://ip-api.com/json/${lookupTarget}?fields=${FIELDS}`,
            { next: { revalidate: 0 } }
        );
        if (!res.ok) return NextResponse.json({ location: "" });

        const data = await res.json();
        if (data.status !== "success") return NextResponse.json({ location: "" });

        const parts = [data.city, data.regionName, data.country].filter(Boolean);
        return NextResponse.json({
            location: parts.join(", "),
            country: data.country || "",
            countryCode: data.countryCode || "",
        });
    } catch {
        return NextResponse.json({ location: "" });
    }
}
