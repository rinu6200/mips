import { http } from "@/lib/http";
import { IDEMPOTENCY_HEADER, sendIdempotent } from "@/lib/idempotentRequest";

jest.mock("@/lib/http", () => ({ http: { post: jest.fn(), put: jest.fn() } }));

const respond = (status: number, body?: unknown) => {
    const make = (): Partial<Response> => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => {
            if (body === undefined) throw new SyntaxError("Unexpected token I");
            return body;
        },
        clone: () => make() as Response,
    });
    return make() as Response;
};

const run = async (promise: Promise<Response>) => {
    await jest.runAllTimersAsync();
    return promise;
};

describe("sendIdempotent", () => {
    beforeEach(() => {
        jest.useFakeTimers();
        (http.post as jest.Mock).mockReset();
    });
    afterEach(() => jest.useRealTimers());

    it("repeats a gateway timeout with the same key until the backend answers", async () => {
        (http.post as jest.Mock)
            .mockResolvedValueOnce(respond(500))
            .mockResolvedValueOnce(respond(409, { success: false, code: "submission_in_progress" }))
            .mockResolvedValueOnce(respond(200, { success: true, issueKey: "UN-1", duplicateSubmission: true }));

        const response = await run(sendIdempotent("post", "/api/jira/tickets", { a: 1 }, "key-12345678"));

        expect(response.status).toBe(200);
        expect(http.post).toHaveBeenCalledTimes(3);
        for (const call of (http.post as jest.Mock).mock.calls) {
            expect(call).toEqual(["/api/jira/tickets", { a: 1 }, { headers: { [IDEMPOTENCY_HEADER]: "key-12345678" } }]);
        }
    });

    it.each([
        ["a backend validation error", respond(400, { success: false, error: "bad" })],
        ["a backend error with a JSON body", respond(500, { success: false, error: "Internal server error" })],
        ["an unrelated 409", respond(409, { success: false, error: "A resubmission is already in progress" })],
    ])("does not repeat %s", async (_label, failure) => {
        (http.post as jest.Mock).mockResolvedValueOnce(failure);

        const response = await run(sendIdempotent("post", "/api/x", {}, "key-12345678"));

        expect(response).toBe(failure);
        expect(http.post).toHaveBeenCalledTimes(1);
    });

    it("gives up after the retry schedule and returns the last response", async () => {
        (http.post as jest.Mock).mockResolvedValue(respond(504));

        const response = await run(sendIdempotent("post", "/api/x", {}, "key-12345678", [10, 20]));

        expect(response.status).toBe(504);
        expect(http.post).toHaveBeenCalledTimes(3);
    });
});
