"use client";

import React, { useEffect, Suspense } from "react";
import { useRouter } from "next/navigation";
import { DashboardLayout } from "../layout/DashboardLayout";
import { Flex } from "@/components/ui/Flex/Flex";
import { Spin } from "@/components/ui/Spin/Spin";
import { useTicketService } from "@/hooks/useTicketService";
import { useUserSession } from "@/hooks/useUserSession";
import DashboardContent from "./DashboardContent";
function DashboardPageContent() {
    const router = useRouter();
    const { tickets, loading: ticketsLoading, error } = useTicketService();
    const { user, loading: userLoading } = useUserSession();
    const validGroups = user?.groups?.filter((group: string) => group !== "your-external-mips-group-id") || [];
    const isRestricted = !userLoading && validGroups.length === 0;

    // Total loading state
    const loading = (ticketsLoading && tickets.length === 0) || userLoading;

    // Redirect to login if not authenticated
    useEffect(() => {
        if (error === "Not authenticated") {
            router.push("/login");
        }
    }, [error, router]);

    return (
        <DashboardLayout isRestrictedView={isRestricted}>
            <DashboardContent isRestricted={isRestricted} />
        </DashboardLayout>
    );
}

export default function DashboardPage() {
    return (
        <Suspense fallback={
            <DashboardLayout>
                <Flex align="center" justify="center" className="min-h-[60vh]">
                    <Spin size="lg" />
                </Flex>
            </DashboardLayout>
        }>
            <DashboardPageContent />
        </Suspense>
    );
}
