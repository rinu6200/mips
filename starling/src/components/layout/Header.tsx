"use client";

import { useTicketService } from "@/hooks/useTicketService";
import { Menu, HelpCircle, ChevronDown, ExternalLink, Megaphone } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo, Tooltip } from "../ui";
import { Dropdown } from "../ui/Dropdown/Dropdown";
import { MobileDrawer } from "./MobileDrawer";
import { ReleaseNotesModal } from "@/components/release-notes/ReleaseNotesModal";
import { ProfileDropdown } from "./ProfileDropdown";
import { useFeatureFlag } from "@/hooks/useFeatureFlag";
import { useUserSession } from "@/hooks/useUserSession";
import { useJira } from "@/context/JiraContext";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { useIsAccessApprover } from "@/hooks/useAccessPermissions";
import { getNavAccessType } from "@/utils/navAccess";
import { getImpersonationStatus } from "@/lib/api";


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

const MIPS_EMPLOYEE_GROUP_ID =
  process.env.NEXT_PUBLIC_MIPS_USER_GROUP_ID || "76422c61-ee06-4fbe-a58d-6ac31f1d58a8";

const EXTERNAL_MIPS_GROUP_ID =
  process.env.NEXT_PUBLIC_EXTERNAL_MIPS_GROUP_ID ||
  "6193cb45-a090-4874-9249-c6704b364a55";

const allNavItems: NavItem[] = [
  { name: "Dashboard", path: "/dashboard" },
  { name: "Support Requests", path: "/tickets" },
  // { name: "Products", path: "/products" },
  // { name: "Customers", path: "/customers" },
  { name: "Knowledge Base", path: "/knowledge-base" },
  { name: "Download Hub", path: "/download-hub" },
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

export function Header({
  isRestrictedView = false
}: {
  isRestrictedView?: boolean
}) {
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isReleaseNotesOpen, setIsReleaseNotesOpen] = useState(false);
  const { hasAccess, loading } = useTicketService();
  const { user, loading: userLoading } = useUserSession();
  const { config, configLoading, hasAccess: hasJiraAccess, organizationLoading } = useJira();
  const navAccessType = getNavAccessType(
    user?.groups,
    config,
  );
  const isNavLoading =
    userLoading || configLoading;

  const isMipsEmployee = !!user &&
    (user.groups.includes(MIPS_EMPLOYEE_GROUP_ID) ||
    user.groups.includes(EXTERNAL_MIPS_GROUP_ID) ||
    user.email.toLowerCase().endsWith("@globalfoundries.com") ||
    user.email.toLowerCase().endsWith("@mips.com"));


  const [isImpersonating, setIsImpersonating] = useState(() => {
    try {
      return !!sessionStorage.getItem('impersonated_user_id');
    } catch {
      return false;
    }
  });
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
  // Filter nav items based on feature flags / employee group
  const { enabled: kbEnabled } = useFeatureFlag('KNOWLEDGE_BASE');
  const { enabled: troposEnabled } = useFeatureFlag('TROPOS');
  const navItems = isNavLoading ? [] : allNavItems.filter(item => {
    if (isRestrictedView) {
      return false; // Handle restricted nav separately or hide all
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
    if (item.path === '/knowledge-base') return kbEnabled;
    // Tropos: feature flag on and in the tropos-internal Entra group.
    if (item.path === '/tropos') return troposEnabled && Boolean(user?.canAccessTropos) && !isImpersonating;
    if (item.path === '/configurator') return isMipsEmployee;
    if (item.path === '/admin') return canAccessAdminPanel || canApproveAccess;
    return true;
  }).map(item => {
    if (item.path !== '/admin' || !item.children) return item;
    // Approvers only get the approvals page; admins don't see it unless they are also approvers.
    return {
      ...item,
      children: item.children.filter(child =>
        child.path === '/admin/access-approvals' ? canApproveAccess
          : child.path === '/admin' ? canAccessAdminPanel : canAccessAdminTools
      ),
    };
  });
  // Compute active tab for mobile drawer: match desktop logic (supports nested routes)
  const activeMobileName = (() => {
    for (const item of allNavItems) {
      const isActive =
        item.path === "/dashboard"
          ? pathname === "/" ||
          pathname === "/dashboard" ||
          pathname.startsWith("/dashboard/")
          : pathname === item.path ||
          pathname.startsWith(item.path + "/");
      if (isActive) return item.name;
    }
    return "Dashboard";
  })();

  return (
    <header className="z-[50] w-full h-20 bg-card dark:bg-card border-b border-border dark:border-border shadow-sm px-4 sm:px-8 flex items-center justify-between shrink-0">
      {/* Left Section: Logo */}
      <div className="flex items-center gap-4 min-w-fit">
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          className="lg:hidden p-2 text-neutral-500 hover:text-neutral-700 hover:bg-neutral-200 rounded-lg transition-colors"
        >
          <Menu className="w-6 h-6" />
        </button>
        <div className="h-7 flex items-center shrink-0">
          <Link href="/dashboard">
            <Logo withText={true} />
          </Link>
        </div>
        {isRestrictedView ? (
          <>
            <div className="hidden lg:flex items-center ml-4">
              <Link
                href="/dashboard"
                className="px-2 min-[1400px]:px-3 py-2 text-[12px] min-[1400px]:text-[13px] text-brand-primary font-semibold transition-all duration-200 whitespace-nowrap uppercase"
              >
                Dashboard
              </Link>
            </div>
          </>
        ) : (
          <div className="hidden lg:block h-6 w-[1px] bg-neutral-300"></div>
        )}
      </div>

      {/* Center Navigation: Desktop Menu */}
      <nav className="hidden lg:flex items-center min-[1600px]:space-x-1 flex-1 px-2 min-[1600px]:px-3">
        {
          navItems.map((item) => {
            const isActive = item.children
              ? item.children.some((c) => pathname === c.path || pathname.startsWith(c.path + "/"))
              : item.path === "/dashboard"
                ? pathname === "/" || pathname === "/dashboard" || pathname.startsWith("/dashboard/")
                : pathname === item.path || pathname.startsWith(item.path + "/");

            const navLinkClass = `px-2 min-[1600px]:px-3 py-2 text-[12px] min-[1600px]:text-[13px] transition-all duration-200 whitespace-nowrap uppercase ${ isActive ? "text-brand-primary font-semibold" : "text-neutral-700 hover:text-neutral-900"
              }`;

            if (item.children) {
              return (
                <Dropdown
                  key={item.name}
                  align="left"
                  width="w-52"
                  trigger={
                    <span className={`${ navLinkClass } flex items-center gap-1 cursor-pointer`}>
                      {item.name}
                      <ChevronDown className="w-3 h-3 opacity-60" />
                    </span>
                  }
                >
                  <div className="px-2 py-1">
                    {item.children.map((c) => (
                      <Link
                        key={c.path}
                        href={c.path}
                        className="block px-4 py-2.5 text-[12px] min-[1400px]:text-[13px] uppercase font-medium text-neutral-700 hover:text-neutral-900 hover:bg-muted transition-colors rounded-md"
                      >
                        {c.name}
                      </Link>
                    ))}
                  </div>
                </Dropdown>
              );
            }

            return item.external ? (
              <a
                key={item.name}
                href={item.path}
                target="_blank"
                rel="noopener noreferrer"
                className={navLinkClass}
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
                    } catch (e) {
                      console.error("Failed to clear filters", e);
                    }
                  }
                }}
                className={navLinkClass}
              >
                {item.name}
              </Link>
            );
          })}
      </nav>

      {/* Right Section: Actions */}
      <div className="flex items-center gap-2 sm:gap-4 shrink-0">
        <div className="hidden md:flex items-center gap-2">
          <a
            href="https://mips.com/atlasportal"
            target="_blank"
            rel="noopener noreferrer"
            className="h-8 px-4 rounded-lg text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-900 hover:bg-neutral-20 dark:hover:bg-neutral-100 transition-colors flex items-center gap-2 text-xs font-medium"
          >
            <span>FAQs</span>
            <ExternalLink className="h-4 w-4" />
          </a>
          <button
            type="button"
            onClick={() => setIsReleaseNotesOpen(true)}
            className="h-8 px-4 rounded-lg text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-900 hover:bg-neutral-20 dark:hover:bg-neutral-100 transition-colors flex items-center gap-2 text-xs font-medium"
            aria-label="What's New"
          >
            <Megaphone className="h-4 w-4" />
            <span>What&apos;s New</span>
          </button>
          {hasJiraAccess && !isImpersonating ? (
            <Link
              href="/tickets/new?L1=Atlas Portal"
              className="h-8 px-4 rounded-lg text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-900 hover:bg-neutral-20 dark:hover:bg-neutral-100 transition-colors flex items-center gap-2 text-xs font-medium"
              aria-label="Help"
            >
              <HelpCircle className="h-4 w-4" />
              <span>Help</span>
            </Link>
          ) : (
            <a
              href="mailto:atlasportal-feedback@globalfoundries.com"
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-4 rounded-lg text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-900 hover:bg-neutral-20 dark:hover:bg-neutral-100 transition-colors flex items-center gap-2 text-xs font-medium"
              aria-label="Help"
            >
              <HelpCircle className="h-4 w-4" />
              <span>Help</span>
            </a>
          )}
        </div>
        <ProfileDropdown />
      </div>

      {/* Mobile Sidebar */}
      <MobileDrawer
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        activeTab={activeMobileName}
        hasTicketAccess={hasAccess}
        isRestrictedView={isRestrictedView}
        kbEnabled={kbEnabled}
        troposEnabled={troposEnabled}
        isMipsEmployee={isMipsEmployee}
        onOpenReleaseNotes={() => setIsReleaseNotesOpen(true)}
      />

      <ReleaseNotesModal
        isOpen={isReleaseNotesOpen}
        onClose={() => setIsReleaseNotesOpen(false)}
      />
    </header>
  );
}


