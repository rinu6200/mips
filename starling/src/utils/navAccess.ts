import type { JiraConfig } from "@/types/ticket";

const LIMITED_NAV_HIDDEN_PATHS = new Set([
  "/knowledge-base",
  "/download-hub",
  "/admin",
]);

const LIMITED_NAV_HIDDEN_NAMES = new Set(["Licenses"]);

export type NavAccessType =
  | "NORMAL"
  | "ACCESS_ONLY"
  | "EVAL_USER";
export const DEFAULT_EVAL_LICENSE_REQUESTER_GROUP_ID =
  process.env.NEXT_PUBLIC_EVAL_LICENSE_REQUESTER_GROUP_ID ||
  "27c3944d-05cd-4753-bb9c-5b3c187e8dee";

export const DEFAULT_ACCESS_REQUEST_USERS_GROUP_ID =
  process.env.NEXT_PUBLIC_ACCESS_REQUEST_USERS_GROUP_ID ||
  "ecfa50c5-d405-44a0-9f36-ccbcddf70a19";


export function getLimitedNavSingleGroupIds(
  config?: Pick<
    JiraConfig,
    "eval_license_requester_group_id" | "access_request_users_group_id"
  > | null,
): Set<string> {
  return new Set(
    [
      config?.eval_license_requester_group_id ||
      DEFAULT_EVAL_LICENSE_REQUESTER_GROUP_ID,
      config?.access_request_users_group_id ||
      DEFAULT_ACCESS_REQUEST_USERS_GROUP_ID,
    ]
      .map((id) => id?.trim())
      .filter((id): id is string => Boolean(id)),
  );
}

/* User belongs to only 1 group and that group is ACCESS_REQUEST_USERS_GROUP_ID:

They should only see Dashboard and Support Requests

User belongs to only 1 group and that group is EVAL_LICENSE_REQUESTER_GROUP_ID:

They should only see Dashboard + Support Requests + Download Hub + LICENSE

User belongs to exactly 2 groups -  ACCESS_REQUEST_USERS_GROUP_ID and EVAL_LICENSE_REQUESTER_GROUP_ID

They should only see Dashboard + Support Requests + Download hub + LICENSE    */
export function getNavAccessType(
  groups?: string[] | null,
  config?: Pick<
    JiraConfig,
    | "eval_license_requester_group_id"
    | "access_request_users_group_id"
    | "training_video_access_group_id"
  > | null,
): NavAccessType {
  if (!groups?.length) {
    return "NORMAL";
  }

  const evalGroupId =
    config?.eval_license_requester_group_id?.trim();

  const accessGroupId =
    config?.access_request_users_group_id?.trim();

  if (!evalGroupId || !accessGroupId) {
    return "NORMAL";
  }

  const trainingGroupId =
    config?.training_video_access_group_id?.trim().toLowerCase();

  const normalizedGroups = groups
    .map((group) => group.trim())
    .filter((group) => !trainingGroupId || group.toLowerCase() !== trainingGroupId);

  if (normalizedGroups.length === 0) {
    return "NORMAL";
  }

  const isOnlyAccessRequestUser =
    normalizedGroups.length === 1 &&
    normalizedGroups.includes(accessGroupId);

  const isOnlyEvalLicenseRequester =
    normalizedGroups.length === 1 &&
    normalizedGroups.includes(evalGroupId);

  const isAccessRequestAndEvalLicenseUser =
    normalizedGroups.length === 2 &&
    normalizedGroups.includes(accessGroupId) &&
    normalizedGroups.includes(evalGroupId);

  if (isOnlyAccessRequestUser) {
    return "ACCESS_ONLY";
  }

  if (
    isOnlyEvalLicenseRequester ||
    isAccessRequestAndEvalLicenseUser
  ) {
    return "EVAL_USER";
  }

  return "NORMAL";
}

export function shouldHideLimitedNavItem(
  itemPath: string,
  useLimitedNav: boolean,
  itemName?: string,
): boolean {
  if (!useLimitedNav) return false;
  return (
    LIMITED_NAV_HIDDEN_PATHS.has(itemPath) ||
    (!!itemName && LIMITED_NAV_HIDDEN_NAMES.has(itemName))
  );
}

/** @deprecated Use shouldHideLimitedNavItem */
export function shouldHideNavItemForEvalOnlyUser(
  itemPath: string,
  isEvalOnlyUser: boolean,
): boolean {
  return shouldHideLimitedNavItem(itemPath, isEvalOnlyUser);
}
