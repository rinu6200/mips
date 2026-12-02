"use client";

import React, { useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { UserCheck, LogOut, Loader2 } from "lucide-react";
import { clearImpersonation, getImpersonationStatus, logImpersonationPageView } from "@/lib/api";
import API_BASE_URL from "@/config/api";
import { clearSessionCache, useUserSession } from "@/hooks/useUserSession";

export default function ImpersonationBanner() {
  const { user } = useUserSession();
  const [userId, setUserId] = useState<string | null>(null);
  const [isExiting, setIsExiting] = useState(false);
  const [exitError, setExitError] = useState<"retry" | "sign-in" | null>(null);
  const pathname = usePathname();
  const lastLoggedPathRef = useRef<string | null>(null);

  useEffect(() => {
    // 1. Initial check from sessionStorage for instant display
    const stored =
      typeof window !== "undefined"
        ? sessionStorage.getItem("impersonated_user_id")
        : null;
    if (stored) {
      setUserId(stored);
    }

    // 2. Validate with backend status to keep in sync
    getImpersonationStatus()
      .then((data) => {
        if (data.impersonated_user_id) {
          setUserId(data.impersonated_user_id);
          sessionStorage.setItem("impersonated_user_id", data.impersonated_user_id);
        } else if (!user?.isImpersonating) {
          setUserId(null);
          sessionStorage.removeItem("impersonated_user_id");
        }
      })
      .catch(() => {
        if (!user?.isImpersonating && !sessionStorage.getItem("impersonated_user_id")) {
          setUserId(null);
        }
      });
  }, [user?.isImpersonating]);

  const isImpersonating = Boolean(userId || user?.isImpersonating);

  // Clean audit logging: logs exactly 1 entry per human page navigation
  useEffect(() => {
    if (!isImpersonating || !pathname) return;

    // Deduplicate so re-renders of the same page don't send extra logs
    if (lastLoggedPathRef.current === pathname) return;
    lastLoggedPathRef.current = pathname;

    const timer = setTimeout(() => {
      const pageTitle = typeof document !== "undefined" ? document.title : undefined;
      logImpersonationPageView(pathname, pageTitle);
    }, 150);

    return () => clearTimeout(timer);
  }, [pathname, isImpersonating]);

  // Don't render anything if impersonation is not active
  if (!isImpersonating) return null;

  const effectiveEmail = userId || user?.impersonatedUserId || user?.email || "";
  const displayName = user?.name || effectiveEmail.split("@")[0] || "Customer";
  const company = user?.company;

  const handleExit = async () => {
    if (isExiting) return;
    setIsExiting(true);
    setExitError(null);
    try {
      await clearImpersonation();
      const response = await fetch(`${API_BASE_URL}/api/auth/session`, {
        credentials: "include",
        cache: "no-store",
      });
      if (response.status === 401) {
        setExitError("sign-in");
        return;
      }
      if (!response.ok) throw new Error(`Session verification failed (${response.status})`);
      const session: { authenticated?: boolean; isImpersonating?: boolean } = await response.json();
      if (session.authenticated !== true || session.isImpersonating !== false) {
        throw new Error("Unable to confirm the original session");
      }
      const status = await getImpersonationStatus();
      if (status.isImpersonating !== false || status.impersonated_user_id !== null) {
        throw new Error("Unable to confirm impersonation cookies were cleared");
      }

      try {
        sessionStorage.removeItem("impersonated_user_id");
      } catch (err) {
        console.warn("Failed to clear impersonation indicator:", err);
      }
      clearSessionCache();
      window.location.href = "/dashboard";
    } catch (err) {
      console.error("Failed to exit customer view:", err);
      setExitError("retry");
    } finally {
      setIsExiting(false);
    }
  };

  return (
    <aside
      role="status"
      aria-label="Customer Impersonation Active"
      className="sticky top-0 z-[60] w-full bg-amber-500/10 dark:bg-amber-500/15 border-b border-amber-500/25 dark:border-amber-500/30 backdrop-blur-md transition-all duration-200"
    >
      <div className="w-full px-4 sm:px-8 py-2 flex items-center justify-between gap-4">
        {/* Left: Indicator Badge + Identity Details */}
        <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-500/30 shrink-0">
            <UserCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            Customer View
          </span>

          <div className="flex items-center gap-1.5 text-xs sm:text-sm text-neutral-800 dark:text-neutral-200 truncate">
            <span className="text-neutral-600 dark:text-neutral-400">Viewing as</span>
            <span className="font-semibold text-neutral-900 dark:text-white truncate">
              {displayName}
            </span>
            {displayName && effectiveEmail && displayName.toLowerCase() !== effectiveEmail.toLowerCase() && (
              <span className="text-neutral-500 dark:text-neutral-400 text-xs hidden sm:inline">
                ({effectiveEmail})
              </span>
            )}
            {company && (
              <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-neutral-200/70 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 ml-1">
                {company}
              </span>
            )}
          </div>
        </div>

        {/* Right: Exit Action Button */}
        <button
          type="button"
          onClick={handleExit}
          disabled={isExiting}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-card dark:bg-card hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-100 border border-border shadow-xs hover:border-neutral-300 dark:hover:border-neutral-700 transition-all active:scale-95 disabled:opacity-50 shrink-0 cursor-pointer"
          title="Exit customer view and return to admin portal"
        >
          {isExiting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-500" />
              <span>Exiting...</span>
            </>
          ) : (
            <>
              <LogOut className="w-3.5 h-3.5 text-neutral-600 dark:text-neutral-400" />
              <span>Exit Customer View</span>
            </>
          )}
        </button>
      </div>
      {exitError && (
        <div role="alert" className="px-4 pb-2 text-sm text-red-700 dark:text-red-300">
          {exitError === "sign-in" ? (
            <>Your session could not be verified. <a className="underline" href="/login">Sign in again</a> or retry.</>
          ) : (
            "Could not exit customer view. Please try again."
          )}
        </div>
      )}
    </aside>
  );
}
