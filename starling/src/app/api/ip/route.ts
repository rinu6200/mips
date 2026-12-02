import { NextRequest, NextResponse } from "next/server";
import { getClientIP } from "@/utils/security";

export async function GET(request: NextRequest) {
    const ip = getClientIP(request);

    if (!ip || ip === "unknown" || ip === "::1" || ip === "127.0.0.1") {
        return NextResponse.json({ location: "" });
    }

    try {
        const res = await fetch(
            `http://ip-api.com/json/${ip}?fields=city,regionName,country,countryCode,status`,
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
