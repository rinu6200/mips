import { NextRequest, NextResponse } from "next/server";
import { getClientIP } from "@/utils/security";

const FIELDS = "city,regionName,country,countryCode,status";
const isLoopback = (ip: string) => !ip || ip === "unknown" || ip === "::1" || ip === "127.0.0.1" || ip === "::ffff:127.0.0.1";

export async function GET(request: NextRequest) {
    const ip = getClientIP(request);
    const isDev = process.env.NODE_ENV !== "production";

    // Local development only: let developers exercise both EAR routing branches.
    const override = (process.env.DEV_GEOLOCATION_COUNTRY || "").trim().toUpperCase();
    if (isDev && /^[A-Z]{2}$/.test(override)) {
        return NextResponse.json({ location: `Development override (${override})`, country: override, countryCode: override });
    }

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
