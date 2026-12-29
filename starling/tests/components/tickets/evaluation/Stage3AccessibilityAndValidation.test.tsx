import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { CountrySelect } from "@/components/tickets/evaluation/fields";
import { DatePicker } from "@/components/ui/DatePicker/DatePicker";
import { RadioGroup } from "@/components/ui/Radio/Radio";
import { COUNTRY_OPTIONS } from "@/utils/evaluation/countries";
import { emptyDraft, validateRequest } from "@/utils/evaluation/intake";
import { isValidIsoDate, validateJiraAnswers } from "@/utils/evaluation/jiraFormEngine";
import { validateAnswers } from "@/utils/evaluation/questionnaireEngine";
import type { JiraQuestionnaire, QuestionnaireTemplate } from "@/types/evaluation";
import epciFixture from "@/utils/evaluation/__tests__/fixtures/jira-full-epci-v4-0.json";

describe("Stage 3 – CountrySelect, DatePicker, Accessibility, and Date Validation", () => {
    it("does not mount the 249 country options while closed, and supports search, keyboard navigation, and sibling clear button", () => {
        const onChange = jest.fn();
        const { container } = render(
            <CountrySelect id="country-test" label="Country" value="" onChange={onChange} />
        );

        expect(COUNTRY_OPTIONS.length).toBeGreaterThanOrEqual(240);
        // Closed state: no listbox portal options and no 249 <option> elements rendered in DOM
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
        expect(container.querySelectorAll("option").length).toBeLessThanOrEqual(1);

        const trigger = screen.getByRole("combobox", { name: /Country/i });
        expect(trigger).toHaveAttribute("aria-expanded", "false");

        // Open via ArrowDown keyboard navigation
        fireEvent.keyDown(trigger, { key: "ArrowDown" });
        const listbox = screen.getByRole("listbox");
        expect(trigger).toHaveAttribute("aria-expanded", "true");
        expect(within(listbox).getAllByRole("option").length).toBe(COUNTRY_OPTIONS.length);

        // Search filters options and Enter selects the active match
        const searchInput = screen.getByLabelText("Search options");
        fireEvent.change(searchInput, { target: { value: "Germany" } });
        const matches = within(listbox).getAllByRole("option");
        expect(matches).toHaveLength(1);
        expect(matches[0]).toHaveTextContent("Germany");

        fireEvent.keyDown(searchInput, { key: "Enter" });
        expect(onChange).toHaveBeenCalledWith("DE");
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

        // Re-render with value="DE": clear button must be a sibling <button>, NOT nested inside combobox <button>
        const { rerender } = render(<CountrySelect id="country-clear" label="Country" value="DE" onChange={onChange} />);
        const clearBtn = screen.getByRole("button", { name: "Clear selection" });
        const combo = screen.getAllByRole("combobox")[1];
        expect(combo.contains(clearBtn)).toBe(false);

        fireEvent.click(clearBtn);
        expect(onChange).toHaveBeenLastCalledWith("");
    });

    it("Escape closes Select menu and restores focus to trigger", () => {
        render(<CountrySelect id="country-esc" label="Country" value="" onChange={() => undefined} />);
        const trigger = screen.getByRole("combobox");
        fireEvent.click(trigger);
        expect(screen.getByRole("listbox")).toBeInTheDocument();

        const searchInput = screen.getByLabelText("Search options");
        fireEvent.keyDown(searchInput, { key: "Escape" });
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
        expect(document.activeElement).toBe(trigger);
    });

    it("syncs DatePicker view month when value is restored, associates label with input, and supports clearing", () => {
        const onChange = jest.fn();
        const onClear = jest.fn();
        const { rerender } = render(
            <DatePicker id="eval-date" label="License Start Date" value={undefined} onChange={onChange} onClear={onClear} />
        );

        const input = screen.getByLabelText("License Start Date");
        expect(input).toHaveAttribute("id", "eval-date");

        // Restore a value in August 2026 and verify the calendar opens on August 2026
        const restored = new Date(2026, 7, 15);
        rerender(<DatePicker id="eval-date" label="License Start Date" value={restored} onChange={onChange} onClear={onClear} />);
        fireEvent.click(input);
        expect(screen.getByRole("dialog", { name: "Choose date" })).toBeInTheDocument();
        expect(screen.getByText("August 2026")).toBeInTheDocument();

        // Escape closes calendar
        fireEvent.keyDown(input, { key: "Escape" });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Clear button resets value via onClear
        fireEvent.click(screen.getByRole("button", { name: "Clear date" }));
        expect(onClear).toHaveBeenCalledTimes(1);
    });

    it("exposes accessible radiogroup semantics and shared input name in RadioGroup", () => {
        const onChange = jest.fn();
        render(
            <RadioGroup
                name="receivesAndUses"
                label="Will your organization receive?"
                required
                options={[
                    { value: "yes", label: "Yes" },
                    { value: "no", label: "No" },
                ]}
                value="yes"
                onChange={onChange}
            />
        );

        const group = screen.getByRole("radiogroup", { name: /Will your organization receive/i });
        expect(group).toHaveAttribute("aria-required", "true");
        const radios = screen.getAllByRole("radio");
        expect(radios).toHaveLength(2);
        expect(radios[0]).toHaveAttribute("name", "receivesAndUses");
        expect(radios[1]).toHaveAttribute("name", "receivesAndUses");
    });

    it("rejects impossible calendar dates like February 30 across intake, JSON, and Jira Forms validators", () => {
        expect(isValidIsoDate("2026-02-30")).toBe(false);
        expect(isValidIsoDate("2025-02-29")).toBe(false);
        expect(isValidIsoDate("2026-04-31")).toBe(false);
        expect(isValidIsoDate("2024-02-29")).toBe(true);

        const draft = emptyDraft();
        draft.request = {
            ...draft.request,
            productId: "prod-1",
            summary: "Test",
            durationDays: "30",
            operatingSystem: "Linux",
            hostId: "001122334455",
            licenseStartDate: "2026-02-30",
        };
        const reqIssues = validateRequest(draft.request, "Node-Locked");
        expect(reqIssues.some((i) => i.questionId === "licenseStartDate")).toBe(true);

        const jsonTemplate: QuestionnaireTemplate = {
            id: "us_person_v0_0",
            title: "Test",
            shortTitle: "Test",
            version: "1",
            sections: [
                {
                    id: "s1",
                    title: "Dates",
                    questions: [{ id: "q_date", label: "Delivery date", type: "date" }],
                },
            ],
        };
        const jsonIssues = validateAnswers(jsonTemplate, { q_date: "2026-02-30" });
        expect(jsonIssues.some((i) => i.questionId === "q_date" && i.message.includes("valid date"))).toBe(true);

        const epci = epciFixture as unknown as JiraQuestionnaire;
        const withDate: JiraQuestionnaire = {
            ...epci,
            fields: {
                ...epci.fields,
                date_test: {
                    id: "date_test",
                    key: "s1.qdate",
                    keySource: "questionKey",
                    label: "Target date",
                    number: null,
                    help: "",
                    note: "",
                    type: "date",
                    jiraType: "da",
                    required: true,
                    validation: {},
                    choices: [],
                    sectionId: "s1",
                },
            },
            sections: [
                {
                    ...epci.sections[0],
                    fieldIds: [...epci.sections[0].fieldIds, "date_test"],
                },
                ...epci.sections.slice(1),
            ],
        };
        const jiraIssues = validateJiraAnswers(withDate, { "s1.qdate": "2026-02-30" });
        expect(jiraIssues.some((i) => i.questionId === "s1.qdate" && i.message.includes("valid date"))).toBe(true);
    });
});
