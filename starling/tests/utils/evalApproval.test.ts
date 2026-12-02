import {
    buildEvalApprovalStages,
    formatApprovalDuration,
    getStatusTransitions,
} from "@/utils/evalApproval";

const day = 24 * 60 * 60 * 1000;
const T0 = Date.parse("2026-01-01T00:00:00.000Z");

describe("eval approval mini-dashboard", () => {
    test("reads normalized status history and reports start, end, and duration", () => {
        const history = [
            { fromStatus: "New", toStatus: "Initial Review", timestamp: new Date(T0 + day).toISOString() },
            { fromStatus: "Initial Review", toStatus: "BU Approval", timestamp: new Date(T0 + 3 * day).toISOString() },
            { fromStatus: "BU Approval", toStatus: "Pending Trade Compliance Approval", timestamp: new Date(T0 + 6 * day).toISOString() },
            { fromStatus: "Pending Trade Compliance Approval", toStatus: "Trade Compliance Approved", timestamp: new Date(T0 + 8 * day).toISOString() },
        ];

        const transitions = getStatusTransitions(history);
        const stages = buildEvalApprovalStages("MetaWare", transitions, "In Progress");

        expect(stages.map((stage) => stage.name)).toEqual([
            "Internal approval (MetaWare)",
            "GTC",
        ]);
        expect(stages[0]).toMatchObject({
            status: "Approved",
            since: history[1].timestamp,
            completedAt: history[2].timestamp,
        });
        expect(stages[1]).toMatchObject({
            status: "Approved",
            since: history[2].timestamp,
            completedAt: history[3].timestamp,
        });
        expect(formatApprovalDuration(stages[0].since, stages[0].completedAt)).toBe("3d 0h");
        expect(formatApprovalDuration(stages[1].since, stages[1].completedAt)).toBe("2d 0h");
    });

    test("shows how long a third-party approval has been pending", () => {
        const started = new Date(Date.now() - (2 * day + 3 * 60 * 60 * 1000)).toISOString();
        const history = [
            { fromStatus: "Initial Review", toStatus: "Pending 3P Approval", timestamp: started },
        ];

        const stages = buildEvalApprovalStages(
            "NVIDIA VPU_ORIN",
            getStatusTransitions(history),
            "Pending 3P Approval"
        );

        expect(stages[0].name).toBe("3rd party (NVIDIA)");
        expect(stages[0].status).toBe("Pending");
        expect(stages[0].since).toBe(started);
        expect(stages[0].completedAt).toBeUndefined();
        expect(formatApprovalDuration(stages[0].since)).toBe("2d 3h");
        expect(stages.find((stage) => stage.name === "GTC")?.status).toBe("Not started");
    });

    test("keeps later stages not started while the request is still in initial review", () => {
        const stages = buildEvalApprovalStages("MetaWare", [], "Initial Review");
        expect(stages.every((stage) => stage.status === "Not started")).toBe(true);
    });

    test("reads a raw Jira changelog as well as statusHistory", () => {
        const created = new Date(T0 + 4 * day).toISOString();
        const transitions = getStatusTransitions({
            histories: [
                {
                    created,
                    items: [{ field: "status", fromString: "Initial Review", toString: "Pending BU Approval" }],
                },
            ],
        });

        const stages = buildEvalApprovalStages("ASIP Programmer", transitions, "Pending BU Approval");
        expect(stages[0]).toMatchObject({
            name: "Internal approval (ASIP)",
            status: "Pending",
            since: created,
        });
    });
});
