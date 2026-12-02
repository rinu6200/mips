import {
  isMipsEmployeeEmail,
  isInternalRequestEmail,
  hasNoEffectiveGroups,
  isMipsEmployeeGroup,
  isCustomerAccount,
  isReadOnlyAgentAccount,
  isFullAccessAgentAccount,
  isInternalAccount,
} from "@/lib/accountRole";

describe("lib/accountRole", () => {
  const GF_GROUP = "8c0c2643-30bc-4c48-a0d1-b7defd8b362d";
  const MIPS_GROUP = (
    process.env.NEXT_PUBLIC_MIPS_USER_GROUP_ID || "76422c61-ee06-4fbe-a58d-6ac31f1d58a8"
  ).trim().toLowerCase();

  describe("isMipsEmployeeEmail", () => {
    test("returns true for valid @mips.com emails", () => {
      expect(isMipsEmployeeEmail("user@mips.com")).toBe(true);
      expect(isMipsEmployeeEmail("  ALICE@MIPS.COM  ")).toBe(true);
    });

    test("returns false for non-mips emails or null/empty", () => {
      expect(isMipsEmployeeEmail("user@example.com")).toBe(false);
      expect(isMipsEmployeeEmail(null)).toBe(false);
      expect(isMipsEmployeeEmail(undefined)).toBe(false);
      expect(isMipsEmployeeEmail("")).toBe(false);
    });
  });

  describe("isInternalRequestEmail", () => {
    test("returns true for @mips.com and @globalfoundries.com", () => {
      expect(isInternalRequestEmail("user@mips.com")).toBe(true);
      expect(isInternalRequestEmail("partner@globalfoundries.com")).toBe(true);
      expect(isInternalRequestEmail("  USER@GLOBALFOUNDRIES.COM  ")).toBe(true);
    });

    test("returns false for external domains or empty values", () => {
      expect(isInternalRequestEmail("other@gmail.com")).toBe(false);
      expect(isInternalRequestEmail(null)).toBe(false);
      expect(isInternalRequestEmail("")).toBe(false);
    });
  });

  describe("hasNoEffectiveGroups", () => {
    test("returns true when groups array is empty or only contains GF baseline group", () => {
      expect(hasNoEffectiveGroups([])).toBe(true);
      expect(hasNoEffectiveGroups([GF_GROUP])).toBe(true);
      expect(hasNoEffectiveGroups([`  ${GF_GROUP.toUpperCase()}  `])).toBe(true);
    });

    test("returns false when groups array has non-baseline groups", () => {
      expect(hasNoEffectiveGroups([GF_GROUP, "other-group-id"])).toBe(false);
      expect(hasNoEffectiveGroups(["another-group-id"])).toBe(false);
    });

    test("returns false when groups is not an array", () => {
      expect(hasNoEffectiveGroups(null)).toBe(false);
      expect(hasNoEffectiveGroups(undefined)).toBe(false);
    });
  });

  describe("isMipsEmployeeGroup", () => {
    test("returns true if groups contains MIPS group ID or contains 'mips'", () => {
      expect(isMipsEmployeeGroup([MIPS_GROUP])).toBe(true);
      expect(isMipsEmployeeGroup(["all-mips-employees"])).toBe(true);
      expect(isMipsEmployeeGroup(["some-group", ` ${MIPS_GROUP} `])).toBe(true);
    });

    test("returns false if no MIPS group matches or array is invalid", () => {
      expect(isMipsEmployeeGroup(["partner-group"])).toBe(false);
      expect(isMipsEmployeeGroup([])).toBe(false);
      expect(isMipsEmployeeGroup(null)).toBe(false);
      expect(isMipsEmployeeGroup(undefined)).toBe(false);
    });
  });

  describe("account type helpers", () => {
    test("isCustomerAccount", () => {
      expect(isCustomerAccount("customer")).toBe(true);
      expect(isCustomerAccount("  CUSTOMER  ")).toBe(true);
      expect(isCustomerAccount("atlassian")).toBe(false);
      expect(isCustomerAccount(null)).toBe(false);
    });

    test("isReadOnlyAgentAccount", () => {
      expect(isReadOnlyAgentAccount("readonlyagent")).toBe(true);
      expect(isReadOnlyAgentAccount("  ReadOnlyAgent ")).toBe(true);
      expect(isReadOnlyAgentAccount("atlassian")).toBe(false);
      expect(isReadOnlyAgentAccount(undefined)).toBe(false);
    });

    test("isFullAccessAgentAccount", () => {
      expect(isFullAccessAgentAccount("atlassian")).toBe(true);
      expect(isFullAccessAgentAccount("  ATLASSIAN ")).toBe(true);
      expect(isFullAccessAgentAccount("customer")).toBe(false);
      expect(isFullAccessAgentAccount(null)).toBe(false);
    });

    test("isInternalAccount matches any agent, mips email, or mips group", () => {
      expect(isInternalAccount("atlassian", null, null)).toBe(true);
      expect(isInternalAccount("readonlyagent", null, null)).toBe(true);
      expect(isInternalAccount("customer", "john@mips.com", null)).toBe(true);
      expect(isInternalAccount("customer", "ext@client.com", ["mips-team"])).toBe(true);
      expect(isInternalAccount("customer", "ext@client.com", ["other-group"])).toBe(false);
      expect(isInternalAccount(null, null, null)).toBe(false);
    });
  });
});

