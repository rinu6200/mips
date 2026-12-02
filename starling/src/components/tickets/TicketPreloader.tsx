"use client";

import { useEffect } from "react";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useUserSession } from "@/hooks/useUserSession";

export function TicketPreloader() {
    const { preload } = useTicketOptions();
    const { user, loading } = useUserSession();

    useEffect(() => {
        if (!loading && user?.username) {
            preload(user.username);
        }
    }, [loading, user?.username, preload]);

    return null;
}
