import React from "react";
import { useMsal } from "@azure/msal-react";
import { useRouter } from "next/navigation";
import { useUserSession, clearSessionCache } from "@/hooks/useUserSession";
import { Avatar, Dropdown, Flex, Spin, Text } from "@/components/ui";
import { Settings, LogOut, KeyRound } from "lucide-react";
import { http } from "@/lib/http";
import { buildCiamLogoutUrl } from "@/lib/ciam";
import { ThemeToggle } from "@/components/ThemeToggle";
import { isInternalRequestEmail } from "@/lib/accountRole";
import { logoutPortal } from "@/utils/auth/logoutPortal";

export function ProfileDropdown() {
  const { user, loading } = useUserSession();
  const { accounts, instance } = useMsal();
  const router = useRouter();

  const handleLogout = async () => {
    try {
      const result = await logoutPortal({
        instance,
        accounts,
        email: user?.username,
      });
      if (result === "complete") {
        router.push("/login");
      }
    } catch (error) {
      console.error("Logout error:", error);
      window.alert("Logout could not be completed. Please try again.");
    }
  };

  if (loading || !user) {
    return (
      <div
        className="w-8 h-8 rounded-full border-2 border-border shadow-sm bg-neutral-200 dark:bg-neutral-800 animate-pulse shrink-0"
        aria-hidden="true"
      />
    );
  }

  const dropdownItems = [
    { label: "Account Settings", href: "/account-settings", icon: Settings },
    ...(isInternalRequestEmail(user.email || user.username)
      ? [{ label: "Request Access", href: "/request-access", icon: KeyRound }]
      : []),
    { label: "Logout", onClick: handleLogout, icon: LogOut, variant: "danger" as const },
  ];

  const header = (
    <Flex direction="column" gap="0.5" className="p-4">
      <Text size="sm" weight="bold" color="neutral-900" truncate>
        {user.name}
      </Text>
      <Text size="xs" weight="medium" color="neutral-400" truncate title={user.username}>
        {user.username}
      </Text>
    </Flex>
  );

  const footer = (
    <Flex align="center" justify="between" className="px-4 py-3">
      <Text size="xs" weight="medium" color="neutral-400">
        Theme
      </Text>
      <ThemeToggle />
    </Flex>
  );

  return (
    <Dropdown
      align="right"
      header={header}
      items={dropdownItems}
      footer={footer}
      trigger={
        <button aria-label="User profile">
          <Avatar
            name={user.name}
            src={user.profileImage ?? undefined}
            initials={user.initials}
            size="sm"
            variant="violet"
          />
        </button>
      }
    />
  );
}
