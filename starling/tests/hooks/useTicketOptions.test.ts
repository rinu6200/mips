import { renderHook, act } from "@testing-library/react";
import { useTicketOptions, globalOptionsCache } from "@/hooks/useTicketOptions";
import { http } from "@/lib/http";

jest.mock("@/lib/http");

const mockedHttp = http as jest.Mocked<typeof http>;

describe("useTicketOptions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedHttp.get.mockReset();
    jest.spyOn(console, "error").mockImplementation(() => { });
    Object.keys(globalOptionsCache).forEach((k) => delete globalOptionsCache[k]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("handles fetchJiraConfig failure", async () => {
    mockedHttp.get.mockRejectedValueOnce(new Error("Server down"));

    const { result } = renderHook(() => useTicketOptions());
    let res: any;
    await act(async () => {
      res = await result.current.fetchJiraConfig();
    });
    expect(res).toBeNull();
  });

  it("fetches Jira config and caches in memory", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ support_request_type_id: "REQ-1" }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let config: any;
    await act(async () => {
      config = await result.current.fetchJiraConfig();
    });

    expect(config).toEqual({ support_request_type_id: "REQ-1" });
    expect(mockedHttp.get).toHaveBeenCalledWith("/api/jira/config");

    // Re-call returns cached config without calling http.get
    mockedHttp.get.mockClear();
    let cachedConfig: any;
    await act(async () => {
      cachedConfig = await result.current.fetchJiraConfig();
    });
    expect(cachedConfig).toEqual({ support_request_type_id: "REQ-1" });
    expect(mockedHttp.get).not.toHaveBeenCalled();
  });

  it("fetches bulk options and field options with robust ID and value extraction", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        options: { priority: [{ value: "1", label: "High" }] },
      }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let bulk: any;
    await act(async () => {
      bulk = await result.current.fetchBulkOptions("TYPE-1");
    });
    expect(bulk.priority[0].label).toBe("High");

    // Field options with complex object IDs
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        values: [
          { id: { key: "comp-1" }, name: "Component 1" },
          { id: "simple-2", displayName: "Component 2" },
        ],
      }),
    } as any);

    let fieldOpts: any;
    await act(async () => {
      fieldOpts = await result.current.fetchFieldOptions("TYPE-1", "comp-field");
    });
    expect(fieldOpts.length).toBe(2);
    expect(fieldOpts[0].label).toBe("Component 1");
    expect(fieldOpts[1].value).toBe("simple-2");
  });

  it("fetches service desk users, agents, and colleagues with email parsing", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [
        { accountId: "acc-1", emailAddress: "alice@mips.com", displayName: "alice@mips.com" },
        "plain-username",
      ],
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let users: any;
    await act(async () => {
      users = await result.current.fetchAllServiceDeskUsers();
    });
    expect(users[0].label).toBe("alice");
    expect(users[0].emailAddress).toBe("alice@mips.com");
    expect(users[1].value).toBe("plain-username");

    // Agents
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        users: [{ account_id: "agent-1", name: "Agent Smith" }],
      }),
    } as any);

    let agents: any;
    await act(async () => {
      agents = await result.current.fetchServiceDeskAgents();
    });
    expect(agents[0].value).toBe("agent-1");
    expect(agents[0].label).toBe("Agent Smith");

    // Colleagues
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        values: [{ accountId: "col-1", displayName: "Colleague One" }],
      }),
    } as any);

    let colleagues: any;
    await act(async () => {
      colleagues = await result.current.fetchColleagues("acc-1");
    });
    expect(colleagues[0].label).toBe("Colleague One");
  });

  it("uses alternate ID, label, and email fields for user option sources", async () => {
    const records = [
      { accountId: "account", displayName: "Display Name", emailAddress: "display@example.com" },
      { id: "id", name: "Named User", email: "named@example.com" },
      { user_id: "user-id", full_name: "Full Name" },
      { account_id: "account-id", label: "Label User" },
      { value: "value", emailAddress: "address@example.com" },
      { email: "email@example.com" },
      "plain-user",
      {},
    ];
    const { result } = renderHook(() => useTicketOptions());

    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ values: records }),
    } as any);
    let serviceUsers: any[];
    await act(async () => {
      serviceUsers = await result.current.fetchAllServiceDeskUsers();
    });
    expect(serviceUsers!.map((user) => user.label)).toEqual([
      "Display Name",
      "Named User",
      "Full Name",
      "Label User",
      "address",
      "email",
      "plain-user",
      "Unknown User",
    ]);
    expect(serviceUsers!.map((user) => user.value)).toEqual([
      "account",
      "id",
      "user-id",
      "account-id",
      "value",
      "",
      "plain-user",
      "",
    ]);

    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ users: records }),
    } as any);
    let agents: any[];
    await act(async () => {
      agents = await result.current.fetchServiceDeskAgents();
    });
    expect(agents!.map((agent) => agent.label)).toContain("Unknown Agent");

    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ users: records }),
    } as any);
    let colleagues: any[];
    await act(async () => {
      colleagues = await result.current.fetchColleagues("alternate-fields");
    });
    expect(colleagues!.map((colleague) => colleague.label)).toContain("Unknown User");

    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      json: async () => [
        { id: { value: "value-id" }, name: "By Name" },
        { key: { other: "key-object" }, displayName: "By Display Name" },
        { key: "key-id", name: "By Key" },
        { value: "By Value" },
        {},
      ],
    } as any);
    let fieldOptions: any[];
    await act(async () => {
      fieldOptions = await result.current.fetchFieldOptions("TYPE", "alternate-field");
    });
    expect(fieldOptions!.map((option) => option.value)).toEqual([
      "value-id",
      '{"other":"key-object"}',
      "key-id",
      "By Value",
      "",
    ]);
    expect(fieldOptions!.map((option) => option.label)).toEqual([
      "By Name",
      "By Display Name",
      "By Key",
      "By Value",
      "Unknown",
    ]);
  });

  it("fetches account type and organization list", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        userCategory: "INTERNAL",
        accountId: "acc-int",
        organizations: ["10", "20"],
        accountType: "employee",
      }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let accType: any;
    await act(async () => {
      accType = await result.current.fetchAccountType("test@mips.com");
    });
    expect(accType.userCategory).toBe("internal");
    expect(accType.isMapped).toBe(true);

    // Organization lookup
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        organizationIds: [{ id: "101" }, 102, "invalid"],
      }),
    } as any);

    let orgList: any;
    await act(async () => {
      orgList = await result.current.fetchOrganizationList("acc-int");
    });
    expect(orgList).toEqual([101, 102]);
  });

  it("fetches all organizations and users by organization", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        organizations: [{ id: 1, name: "Acme Corp" }],
      }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let orgs: any;
    await act(async () => {
      orgs = await result.current.fetchAllOrganizations();
    });
    expect(orgs[0].label).toBe("Acme Corp");

    // Users by organization
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        users: [{ accountId: "u-1", displayName: "Bob" }],
      }),
    } as any);

    let orgUsers: any;
    await act(async () => {
      orgUsers = await result.current.fetchUsersByOrganization("1");
    });
    expect(orgUsers[0].label).toBe("Bob");
  });

  it("fetches eval product options and filters hidden products", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        options: [
          { label: "MIPS I8500", value: "i8500" },
          { label: "ARC nSIM", value: "nsim" }, // Should be hidden
        ],
      }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let products: any;
    await act(async () => {
      products = await result.current.fetchEvalProductOptions("REQ-EVAL");
    });
    expect(products.length).toBe(1);
    expect(products[0].label).toBe("MIPS I8500");

    // GF Eval options
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        options: [{ label: "GF Product 1", value: "gf1" }],
      }),
    } as any);

    let gfProducts: any;
    await act(async () => {
      gfProducts = await result.current.fetchGFEvalProductOptions("REQ-GF");
    });
    expect(gfProducts[0].label).toBe("GF Product 1");
  });

  it("fetches projects, issue types, priorities, eval eligibility, form design, and runs preload", async () => {
    // Projects
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        projects: [{ id: "proj-1", key: "UN", name: "User Network" }],
      }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let projects: any;
    await act(async () => {
      projects = await result.current.fetchProjects();
    });
    expect(projects[0].key).toBe("UN");

    // Issue types
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        issue_types: [{ id: "it-1", name: "Story" }],
      }),
    } as any);

    let issueTypes: any;
    await act(async () => {
      issueTypes = await result.current.fetchIssueTypes("proj-1");
    });
    expect(issueTypes[0].label).toBe("Story");

    // Priorities
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        priorities: [{ id: "p-1", name: "Critical" }],
      }),
    } as any);

    let priorities: any;
    await act(async () => {
      priorities = await result.current.fetchPriorities("proj-1");
    });
    expect(priorities[0].label).toBe("Critical");

    // Eval eligibility
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ canCreateEval: true }),
    } as any);

    let eligibility: any;
    await act(async () => {
      eligibility = await result.current.fetchEvalEligibility();
    });
    expect(eligibility.canCreateEval).toBe(true);

    // Form design
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ schema: { type: "object" } }),
    } as any);

    let design: any;
    await act(async () => {
      design = await result.current.fetchEvalFormDesign("REQ-DESIGN");
    });
    expect(design.schema.type).toBe("object");

    // Preload
    await act(async () => {
      await result.current.preload("preload@mips.com");
    });
  });

  it("handles non-ok responses, network errors, and organization list payload shapes", async () => {
    const { result } = renderHook(() => useTicketOptions());

    // Payload shapes for fetchOrganizationList
    mockedHttp.get
      .mockResolvedValueOnce({ ok: true, json: async () => [10, { id: "20" }] } as any)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ values: [{ organizationId: "30" }] }) } as any)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ organizations: ["40"] }) } as any);

    await act(async () => {
      expect(await result.current.fetchOrganizationList("u1@mips.com")).toEqual([10, 20]);
      expect(await result.current.fetchOrganizationList("u2@mips.com")).toEqual([30]);
      expect(await result.current.fetchOrganizationList("u3@mips.com")).toEqual([40]);
    });

    // Non-ok responses across fetch methods
    mockedHttp.get.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) } as any);
    await act(async () => {
      await result.current.fetchBulkOptions("sd-fail");
      await result.current.fetchFieldOptions("req-fail", "f-fail");
      await result.current.fetchAllServiceDeskUsers();
      await result.current.fetchColleagues("col-fail");
      await result.current.fetchOrganizationList("org-fail@mips.com");
      await result.current.fetchAllOrganizations();
      await result.current.fetchUsersByOrganization("org-id-fail");
      await result.current.fetchEvalProductOptions("req-fail");
      await result.current.fetchProjects();
      await result.current.fetchIssueTypes("p-fail");
      await result.current.fetchPriorities("p-fail");
      await result.current.fetchEvalEligibility();
      await result.current.fetchEvalFormDesign("req-fail");
    });

    // Network rejections across fetch methods
    mockedHttp.get.mockRejectedValue(new Error("Network fail"));
    await act(async () => {
      await result.current.fetchBulkOptions("sd-err");
      await result.current.fetchFieldOptions("req-err", "f-err");
      await result.current.fetchAllServiceDeskUsers();
      await result.current.fetchColleagues("col-err");
      await result.current.fetchServiceDeskAgents();
      await result.current.fetchAccountType("acc-err@mips.com");
      await result.current.fetchOrganizationList("org-err@mips.com");
      await result.current.fetchAllOrganizations();
      await result.current.fetchUsersByOrganization("org-id-err");
      await result.current.fetchEvalProductOptions("req-err");
      await result.current.fetchProjects();
      await result.current.fetchIssueTypes("p-err");
      await result.current.fetchPriorities("p-err");
      await result.current.fetchEvalEligibility();
      await result.current.fetchEvalFormDesign("req-err");
      await result.current.fetchGFEvalProductOptions("req-gf-err");

      // Clear cached keys to test catch blocks on individual functions
      delete globalOptionsCache["all-users-sd"];
      await result.current.fetchAllServiceDeskUsers();

      delete globalOptionsCache["jira-projects"];
      await result.current.fetchProjects();

      delete globalOptionsCache["eval-eligibility"];
      await result.current.fetchEvalEligibility();
    });
  });

  it("covers all payload structures for organizations and users by org (lines 263, 265, 298, 300)", async () => {
    const { result } = renderHook(() => useTicketOptions());

    // 1. fetchAllOrganizations with array data
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [{ id: "org-arr", name: "Array Org" }],
    } as any);

    let orgs: any;
    await act(async () => {
      orgs = await result.current.fetchAllOrganizations();
    });
    expect(orgs[0].label).toBe("Array Org");

    // 2. fetchAllOrganizations with data.values
    delete globalOptionsCache["all-orgs-sd"];
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ values: [{ id: "org-val", name: "Values Org" }] }),
    } as any);

    await act(async () => {
      orgs = await result.current.fetchAllOrganizations();
    });
    expect(orgs[0].label).toBe("Values Org");

    // 3. fetchUsersByOrganization with array data
    delete globalOptionsCache["org-users-org-arr"];
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [{ accountId: "u-arr", displayName: "User Array" }],
    } as any);

    let users: any;
    await act(async () => {
      users = await result.current.fetchUsersByOrganization("org-arr");
    });
    expect(users[0].label).toBe("User Array");

    // 4. fetchUsersByOrganization with data.values
    delete globalOptionsCache["org-users-org-val"];
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ values: [{ accountId: "u-val", displayName: "User Values" }] }),
    } as any);

    await act(async () => {
      users = await result.current.fetchUsersByOrganization("org-val");
    });
    expect(users[0].label).toBe("User Values");
  });

  it("fetches and caches occurred at options", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        options: [
          { value: "Regression Testing", label: "Regression Testing" },
          { value: "Release", label: "Release" },
        ],
      }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let options: any;
    await act(async () => {
      options = await result.current.fetchOccurredAtOptions();
    });

    expect(mockedHttp.get).toHaveBeenCalledWith("/api/jira/occurred-at/options");
    expect(options).toHaveLength(2);
    expect(options[0]).toEqual({
      value: "Regression Testing",
      label: "Regression Testing",
    });

    // Caching check
    mockedHttp.get.mockClear();
    let cachedOptions: any;
    await act(async () => {
      cachedOptions = await result.current.fetchOccurredAtOptions();
    });
    expect(mockedHttp.get).not.toHaveBeenCalled();
    expect(cachedOptions).toEqual(options);

    // Error handling check
    delete globalOptionsCache["jira-occurred-at-options-all-all"];
    mockedHttp.get.mockRejectedValueOnce(new Error("Network failure"));
    let errorOptions: any;
    await act(async () => {
      errorOptions = await result.current.fetchOccurredAtOptions();
    });
    expect(errorOptions).toEqual([]);
  });

  it("fetches linked-only projects with linkedOnly=true query param and caches separately", async () => {
    delete globalOptionsCache["jira-projects"];
    delete globalOptionsCache["jira-projects-linked-only"];

    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        projects: [
          { id: "10400", key: "ASIP2", name: "ASIP" },
          { id: "10401", key: "P10047092", name: "ARC Infrastructure" },
        ],
      }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let linkedProjects: any;
    await act(async () => {
      linkedProjects = await result.current.fetchProjects(true);
    });

    expect(mockedHttp.get).toHaveBeenCalledWith("/api/jira/projects?linkedOnly=true");
    expect(linkedProjects).toHaveLength(2);
    expect(linkedProjects[0]).toEqual({
      value: "10400",
      label: "ASIP",
      key: "ASIP2",
      name: "ASIP",
    });

    // Cached on second call
    mockedHttp.get.mockClear();
    let cachedLinked: any;
    await act(async () => {
      cachedLinked = await result.current.fetchProjects(true);
    });
    expect(mockedHttp.get).not.toHaveBeenCalled();
    expect(cachedLinked).toEqual(linkedProjects);

    // Calling without linkedOnly hits the unfiltered endpoint
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        projects: [{ id: "999", key: "ALL", name: "All Project" }],
      }),
    } as any);

    let allProjects: any;
    await act(async () => {
      allProjects = await result.current.fetchProjects();
    });
    expect(mockedHttp.get).toHaveBeenCalledWith("/api/jira/projects");
    expect(allProjects).toHaveLength(1);
  });

  it("fetches priorities scoped by issueTypeId and caches per project and issue type", async () => {
    delete globalOptionsCache["jira-priorities-10400-20001"];
    delete globalOptionsCache["jira-priorities-10400-20002"];

    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        priorities: [{ id: "1", name: "High" }],
      }),
    } as any);

    const { result } = renderHook(() => useTicketOptions());

    let bugPriorities: any;
    await act(async () => {
      bugPriorities = await result.current.fetchPriorities("10400", "20001");
    });
    expect(mockedHttp.get).toHaveBeenCalledWith("/api/jira/projects/10400/priorities?issueTypeId=20001");
    expect(bugPriorities).toEqual([{ value: "1", label: "High" }]);

    // Second call for Bug is served from cache
    mockedHttp.get.mockClear();
    let cachedBugPriorities: any;
    await act(async () => {
      cachedBugPriorities = await result.current.fetchPriorities("10400", "20001");
    });
    expect(mockedHttp.get).not.toHaveBeenCalled();
    expect(cachedBugPriorities).toEqual(bugPriorities);

    // Story issue type has no priorities (confirmed empty response is cached)
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        priorities: [],
      }),
    } as any);

    let storyPriorities: any;
    await act(async () => {
      storyPriorities = await result.current.fetchPriorities("10400", "20002");
    });
    expect(mockedHttp.get).toHaveBeenCalledWith("/api/jira/projects/10400/priorities?issueTypeId=20002");
    expect(storyPriorities).toEqual([]);

    // Second call for Story hits cache without re-fetching
    mockedHttp.get.mockClear();
    let cachedStoryPriorities: any;
    await act(async () => {
      cachedStoryPriorities = await result.current.fetchPriorities("10400", "20002");
    });
    expect(mockedHttp.get).not.toHaveBeenCalled();
    expect(cachedStoryPriorities).toEqual([]);
  });
});
