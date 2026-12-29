"use client";

import { useState, useEffect } from "react";
import { X, HelpCircle, ExternalLink, ChevronDown, Megaphone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "../ui";
import { useUserSession } from "@/hooks/useUserSession";
import { useJira } from "@/context/JiraContext";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { useIsAccessApprover } from "@/hooks/useAccessPermissions";
import { getNavAccessType } from "@/utils/navAccess";
import { getImpersonationStatus } from "@/lib/api";

interface MobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: string;
  hasTicketAccess?: boolean;
  loading?: boolean;
  isRestrictedView?: boolean;
  kbEnabled?: boolean;
  troposEnabled?: boolean;
  isMipsEmployee?: boolean;
  onOpenReleaseNotes?: () => void;
}

interface NavChild {
  name: string;
  path: string;
}

interface NavItem {
  name: string;
  path: string;
  external?: boolean;
  children?: NavChild[];
}

export const allNavItems: NavItem[] = [
  { name: "Dashboard", path: "/dashboard" },
  { name: "Support Requests", path: "/tickets" },
  // { name: "Products", path: "/products" },
  // { name: "Customers", path: "/customers" },
  { name: "Download Hub", path: "/download-hub" },
  { name: "Knowledge Base", path: "/knowledge-base" },
  { name: "Config Studio", path: "/configurator" },
  { name: "Tropos", path: "/tropos" },
  {
    name: "Licenses",
    path:
      `${ process.env.NEXT_PUBLIC_FNO_LICENSE_URL }` ||
      `https://atlasportal-uat.flexnetoperations.com/flexnet/operationsportal/activatables_VIEW.do`,
    external: true,
  },
  {
    name: "Admin",
    path: "/admin",
    children: [
      { name: "Admin Panel", path: "/admin" },
      { name: "Product Master", path: "/admin/product-master" },
      { name: "Customer Master", path: "/admin/customer-master" },
      { name: "Product Explorer", path: "/product-explorer" },
      { name: "Access Approvals", path: "/admin/access-approvals" },
    ],
  },
];

export function MobileDrawer({
  isOpen,
  onClose,
  activeTab,
  hasTicketAccess,
  loading = false,
  isRestrictedView,
  kbEnabled = false,
  troposEnabled = false,
  isMipsEmployee = false,
  onOpenReleaseNotes,
}: MobileDrawerProps) {
  const router = useRouter();
  const { user, loading: userLoading } = useUserSession();
  const { config, configLoading, hasAccess: hasJiraAccess } = useJira();

  const isNavLoading = userLoading || configLoading;
  const navAccessType = getNavAccessType(
    user?.groups,
    config,
  );
 
  const [isImpersonating, setIsImpersonating] = useState(false);
  useEffect(() => {
    if (isRestrictedView || !user?.email) return;
    getImpersonationStatus()
      .then((data) => setIsImpersonating(!!data.impersonated_user_id))
      .catch(() => setIsImpersonating(false));
  }, [isRestrictedView, user?.email]);

   const {
  canAccessAdminPanel: hasAdminPanelAccess,
  canAccessAdminTools: hasAdminToolsAccess,
} = useAdminAccess(
  user?.email,
  !userLoading && !isRestrictedView && !isImpersonating,
);

const { data: isAccessApprover = false } = useIsAccessApprover(
  !!user && !isRestrictedView && !isImpersonating,
);

const canAccessAdminPanel = hasAdminPanelAccess && !isImpersonating;
const canAccessAdminTools = hasAdminToolsAccess && !isImpersonating;
const canApproveAccess = isAccessApprover && !isImpersonating;
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    allNavItems.forEach((item) => {
      if (item.children) {
        const hasActiveChild = item.children.some((child) => activeTab === child.name);
        initial[item.name] = hasActiveChild;
      }
    });
    return initial;
  });

  if (!isOpen) return null;

  // Filter nav items — mirrors the desktop Header filtering logic
  const navItems = isNavLoading
    ? []
    : allNavItems.filter((item) => {
      if (isRestrictedView) {
        return item.name === "Dashboard";
      }

      if (navAccessType === "ACCESS_ONLY") {
        if (
          (item.path === "/knowledge-base" && !user?.canViewTrainingVideos) ||
          item.path === "/download-hub" ||
          item.name === "Licenses"
        ) {
          return false;
        }
      }

      if (navAccessType === "EVAL_USER") {
        if (item.path === "/knowledge-base" && !user?.canViewTrainingVideos) {
          return false;
        }
      }

      if (item.path === "/knowledge-base") {
        return kbEnabled;
      }

      // Tropos: feature flag on and in the tropos-internal Entra group.
      if (item.path === "/tropos") {
        return troposEnabled && Boolean(user?.canAccessTropos) && !isImpersonating;
      }

      if (item.path === "/configurator") {
        return isMipsEmployee;
      }

      if (item.path === "/admin") {
        return canAccessAdminPanel || canApproveAccess;
      }

      return true;
    }).map((item) => {
      if (item.path !== "/admin" || !item.children) return item;
      return {
        ...item,
        children: item.children.filter((child) =>
          child.path === "/admin/access-approvals" ? canApproveAccess
            : child.path === "/admin" ? canAccessAdminPanel : canAccessAdminTools
        ),
      };
    });

  return (
    <div className="fixed inset-0 z-[100] overflow-hidden">
      {/* Overlay */}
      <div
        className="absolute inset-0 bg-black bg-opacity-50 transition-opacity"
        onClick={onClose}
      ></div>

      {/* Drawer */}
      <div className="absolute inset-y-0 left-0 max-w-xs w-full bg-card shadow-xl transform transition-transform ease-in-out duration-300 flex flex-col h-full">
        <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
          <Link href="/dashboard" onClick={onClose}>
            <Logo width={120} withText={true} textClassName="font-bold text-neutral-900 text-[16px] block whitespace-nowrap tracking-tight" />
          </Link>
          <button
            onClick={onClose}
            className="p-2 text-neutral-500 hover:text-neutral-700 bg-neutral-10 hover:bg-neutral-20 rounded-lg transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {!loading &&
            navItems.map((item) => {
              if (item.children) {
                const isExpanded = !!expandedItems[item.name];
                return (
                  <div key={item.name} className="space-y-1">
                    <button
                      onClick={() => {
                        setExpandedItems((prev) => ({
                          ...prev,
                          [item.name]: !prev[item.name],
                        }));
                      }}
                      className="w-full flex items-center justify-between px-4 py-2 rounded-xl font-medium text-sm text-neutral-600 hover:bg-gray-50 transition-all text-left"
                    >
                      <span>{item.name}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-neutral-400 transition-transform duration-200 ${ isExpanded ? "transform rotate-180" : ""
                          }`}
                      />
                    </button>
                    {isExpanded && (
                      <div className="space-y-1 pl-4 border-l border-border ml-6 mt-1">
                        {item.children.map((child) => (
                          <Link
                            key={child.path}
                            href={child.path}
                            onClick={onClose}
                            className={`w-full text-left px-4 py-2.5 rounded-xl font-medium transition-all block text-sm ${ activeTab === child.name
                              ? "bg-brand-primary/10 text-brand-primary"
                              : "text-neutral-600 hover:bg-gray-50"
                              }`}
                          >
                            {child.name}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }

              return item.external ? (
                <a
                  key={item.name}
                  href={item.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  className={`w-full hover:cursor-pointer text-left text-sm px-4 py-2 rounded-xl font-medium transition-all block ${ activeTab === item.name
                    ? "bg-brand-primary/10 text-brand-primary"
                    : "text-neutral-600 hover:bg-gray-50"
                    }`}
                >
                  {item.name}
                </a>
              ) : (
                <Link
                  key={item.name}
                  href={item.path}
                  onClick={() => {
                    if (typeof window !== "undefined" && (item.path === "/tickets" || item.path === "/dashboard")) {
                      try {
                        sessionStorage.removeItem("starling_tickets_list_filters");
                      } catch (e) { }
                    }
                    onClose();
                  }}
                  className={`w-full text-left text-sm px-4 py-2 rounded-xl font-medium transition-all block ${ activeTab === item.name
                    ? "bg-brand-primary/10 text-brand-primary"
                    : "text-neutral-600 hover:bg-gray-50"
                    }`}
                >
                  {item.name}
                </Link>
              );
            })}

          <div className="border-t border-border my-2 mx-2"></div>

          <a
            href="https://mips.com/atlasportal"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="w-full hover:cursor-pointer text-left text-sm px-4 py-2 rounded-xl font-medium transition-all flex items-center gap-3 text-neutral-600 hover:bg-gray-50"
          >
            <ExternalLink className="w-5 h-5 text-neutral-400" />
            <span>FAQs</span>
          </a>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenReleaseNotes?.();
            }}
            className="w-full hover:cursor-pointer text-left text-sm px-4 py-2 rounded-xl font-medium transition-all flex items-center gap-3 text-neutral-600 hover:bg-gray-50"
          >
            <Megaphone className="w-5 h-5 text-neutral-400" />
            <span>What&apos;s New</span>
          </button>

          {hasJiraAccess && !isImpersonating ? (
            <Link
              href="/tickets/new?L1=Atlas Portal"
              onClick={onClose}
              className="w-full hover:cursor-pointer text-left text-sm px-4 py-2 rounded-xl font-medium transition-all flex items-center gap-3 text-neutral-600 hover:bg-gray-50"
            >
              <HelpCircle className="w-5 h-5 text-neutral-400" />
              <span>Help</span>
            </Link>
          ) : (
            <a
              href="mailto:atlasportal-feedback@globalfoundries.com"
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className="w-full hover:cursor-pointer text-left text-sm px-4 py-2 rounded-xl font-medium transition-all flex items-center gap-3 text-neutral-600 hover:bg-gray-50"
            >
              <HelpCircle className="w-5 h-5 text-neutral-400" />
              <span>Help</span>
            </a>
          )}
        </div>

        <div className="p-6 border-t border-border shrink-0 bg-card">
          <p className="text-xs text-neutral-400 font-medium">
            © 2026 MIPS Atlas Portal
          </p>
        </div>
      </div>
    </div>
  );
}
