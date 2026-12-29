import yaml from "js-yaml";
import { COPYRIGHT_MESSAGE } from "@/data/formConfigurator/copyrightMessage";
import {
    DeliveryInfo,
    DesignVerificationObject,
    ExportContext,
    ExportFormat,
    FrontEndEdaTool,
} from "@/types/configurator/formConfigurator/exporterSchemas";
import { QuestionSchema } from "@/types/configurator/formConfigurator/questionSchema";
import { FormSchema } from "@/types/configurator/formConfigurator/formSchema";
import { evaluateShowIf } from "./formLogic";

export type ComputedData = Record<string, unknown>;

const DEFAULT_IP_BLOCK = "css";

export function computeDeliveryPackageName(fields: {
    Customer: string;
    Project: string;
    IPBlock: string;
    IP: string;
    ConfigDescriptor: string;
}): string {
    const { Customer, Project, IPBlock, IP, ConfigDescriptor } = fields;
    return `${Customer}.${Project}.${IPBlock}.${IP}.${ConfigDescriptor}.tar.gz`;
}

export function buildDeliveryConfiguration(ctx: ExportContext): DeliveryInfo {
    // Load the registry-backed lookup after exporter classes have initialized.
    const { getIpSocDisplayNameFromIpId, getCodeNameFromIpId } =
        require("@/utils/configurator/ipSocLookup") as typeof import("@/utils/configurator/ipSocLookup");
    const ipBlock = ctx.ipBlock ?? DEFAULT_IP_BLOCK;
    const deliveryFields = {
        Customer: ctx.customerOrganization ?? "",
        Project: ctx.projectName ?? "",
        IPBlock: ipBlock,
        IP: getIpSocDisplayNameFromIpId(ctx.ipId) ?? "",
        ConfigDescriptor: ctx.configName ?? "",
    };

    return {
        ...deliveryFields,
        ReleaseIPVersion:
            ctx.releaseIpVersion !== undefined && ctx.releaseIpVersion !== null
                ? String(ctx.releaseIpVersion)
                : "",
        CodeName: getCodeNameFromIpId(ctx.ipId),
        RequestDate: ctx.requestDate ?? new Date().toISOString(),
        JiraIdentifier: ctx.jiraIdentifier ?? "",
        DeliveryPackageName: computeDeliveryPackageName(deliveryFields),
        DeliveryRevisionTag: "",
    };
}

/** Select option whose export code is `value`. A "0" key is a hidden-field sentinel, not an option. */
export function optionForExportCode(
    exportCodeByOption: Record<string, number>,
    value: unknown,
): unknown {
    if (value == null || value === "") return value;
    const saved = String(value).trim();
    return (
        Object.keys(exportCodeByOption).find(
            (option) => option !== "0" && String(exportCodeByOption[option]) === saved,
        ) ?? value
    );
}

export abstract class BaseConfigExporter<TFormData = any> {
    
    /**
     * Finalize the export configuration through custom field updates, computed values, and any necessary transformations that are specific to the form being exported.
     */
    abstract finalizeConfig(formData: ComputedData, ctx: ExportContext): any;

    /**
     * Map one stored export value back to the option the form shows.
     * Saved configs keep the encoded value.
     */
    decodePersistedValue(_questionId: string, value: unknown): unknown {
        return value;
    }

    decodePersistedFormValues(values: Record<string, unknown>): Record<string, unknown> {
        return Object.fromEntries(
            Object.entries(values).map(([questionId, value]) => [
                questionId,
                this.decodePersistedValue(questionId, value),
            ]),
        );
    }

    protected cleanRawFormData(rawFormData: ComputedData, ctx: ExportContext): ComputedData {
        const schema = (ctx as any).formSchema as FormSchema | undefined;
        if (!schema) throw new Error("ExportContext is missing formSchema");

        let computedData = {...rawFormData};

        const getHiddenByExportType = (q: QuestionSchema) => {
            if (q.exportedHiddenValue !== undefined) return q.exportedHiddenValue;

            switch (q.exportType) {
                case "yesno":
                    return "No";
                case "string":
                case "number":
                default:
                    return 0;
            }
        };

        const formatQuestionByExportType = (q: QuestionSchema, value: any) => {
            if (value === null || value === undefined) return value;

            switch (q.exportType) {
                case "number": {
                if (value === "") return 0;
                    const n = Number(value);
                    return Number.isFinite(n) ? n : 0;
                }
                case "yesno": //defaults to string for now
                case "string":
                default:
                    return String(value);
            }
        }

        for (const section of schema.sections) {
            const sectionShown = evaluateShowIf(section.showIf, rawFormData);

            for (const q of section.questions) {
                const questionShown = sectionShown && evaluateShowIf(q.showIf, rawFormData);

                if (questionShown) {
                    computedData[q.id] = formatQuestionByExportType(q, computedData[q.id]);
                }else{
                    computedData[q.id] = getHiddenByExportType(q);
                }
            }
        }

        return computedData;
    }

    /**
     * Maps form section IDs to dot-notation paths in the finalized config object.
     * Override in subclasses to declare which output paths should be zeroed when a section is hidden.
     * Example: { core_options: ["I8500Configuration.CoreOptions"] }
     */
    protected sectionKeyMap: Record<string, string[]> = {};

    protected computeSectionVisibility(rawFormData: ComputedData, ctx: ExportContext): Record<string, boolean> {
        const schema = (ctx as any).formSchema as FormSchema;
        const result: Record<string, boolean> = {};
        for (const section of schema.sections) {
            result[section.id] = evaluateShowIf(section.showIf, rawFormData);
        }
        return result;
    }

    protected zeroOutObject(obj: Record<string, any>): Record<string, any> {
        return Object.fromEntries(
            Object.entries(obj).map(([k, v]) => {
                if (v !== null && typeof v === "object" && !Array.isArray(v))
                    return [k, this.zeroOutObject(v)];
                if (typeof v === "number") return [k, 0];
                if (typeof v === "string") return [k, ""];
                return [k, v];
            })
        );
    }

    private getAtPath(obj: any, path: string): any {
        return path.split(".").reduce((acc, key) => acc?.[key], obj);
    }

    private setAtPath(obj: any, path: string, value: any): void {
        const keys = path.split(".");
        const target = keys.slice(0, -1).reduce((acc, key) => acc?.[key], obj);
        if (target != null) target[keys[keys.length - 1]] = value;
    }

    protected applySectionVisibility(config: any, sectionVisibility: Record<string, boolean>): any {
        for (const [sectionId, visible] of Object.entries(sectionVisibility)) {
            if (!visible && this.sectionKeyMap[sectionId]) {
                for (const path of this.sectionKeyMap[sectionId]) {
                    const current = this.getAtPath(config, path);
                    if (current != null && typeof current === "object") {
                        this.setAtPath(config, path, this.zeroOutObject(current));
                    }
                }
            }
        }
        return config;
    }

    public buildConfig(formData: ComputedData, ctx: ExportContext): any {
        const normalized = this.cleanRawFormData(formData, ctx);
        const sectionVisibility = this.computeSectionVisibility(formData, ctx);
        const result = this.finalizeConfig(normalized, ctx);
        return this.applySectionVisibility(result, sectionVisibility);
    }

    abstract buildDvConfiguration(formData: ComputedData, ctx: ExportContext): Record<string, unknown>;

    buildFrontEndEdaTool(_formData: ComputedData, ctx: ExportContext): FrontEndEdaTool {
        return ctx.frontEndEdaTool ?? "Synopsys";
    }

    public buildDesignVerificationObject(
        formData: ComputedData,
        ctx: ExportContext
    ): DesignVerificationObject {
        const { getIpSocDisplayNameFromIpId } =
            require("@/utils/configurator/ipSocLookup") as typeof import("@/utils/configurator/ipSocLookup");
        const ipDisplayName = getIpSocDisplayNameFromIpId(ctx.ipId);
        const normalized = this.cleanRawFormData(formData, ctx);
        const rootKey = `${ipDisplayName}Configuration`;

        return {
            DeliveryConfiguration: buildDeliveryConfiguration(ctx),
            [rootKey]: this.buildDvConfiguration(normalized, ctx),
            FrontEndEDATool: this.buildFrontEndEdaTool(normalized, ctx),
        };
    }

    // ---------- Helpers for building exports----------
    protected getHeader(): string {
        return COPYRIGHT_MESSAGE.trim();
    }

    protected prependRawHeader(body: string): string {
        const header = this.getHeader();
        return `${header}\n\n${body}`;
    }

    protected prependXmlHeader(body: string): string {
        const header = this.getHeader();
        const xmlComment = `<!--\n${header}\n-->`;
        return `${xmlComment}\n\n${body}`;
    }

    protected prependYamlHeader(yamlBody: string): string {
        const header = this.getHeader();

        const commentBlock = header
            .split("\n")
            .map(line => `# ${line}`)
            .join("\n");

        return `${commentBlock}\n\n${yamlBody}`;
    }

    protected objectToXml(obj: any, rootTag = "Configuration"): string {
        const toXml = (value: any, indent = ""): string => {
        return Object.entries(value)
            .map(([key, v]) => {
            const tag = key.replace(/[^a-zA-Z0-9_-]/g, "_");
            if (v && typeof v === "object" && !Array.isArray(v)) {
                return `${indent}<${tag}>\n${toXml(v, indent + "  ")}\n${indent}</${tag}>`;
            } else {
                return `${indent}<${tag}>${v ?? ""}</${tag}>`;
            }
            })
            .join("\n");
        };

        return `<?xml version="1.0" encoding="UTF-8"?>\n<${rootTag}>\n${toXml(
        obj,
        "  "
        )}\n</${rootTag}>`;
    }

    protected flattenForCsv(obj: any, prefix = ""): Record<string, any> {
        return Object.entries(obj).reduce((acc, [key, value]) => {
        const fullKey = prefix ? `${prefix}.${key}` : key;
        if (value && typeof value === "object" && !Array.isArray(value)) {
            Object.assign(acc, this.flattenForCsv(value, fullKey));
        } else {
            acc[fullKey] = value;
        }
        return acc;
        }, {} as Record<string, any>);
    }

    // ---------- Concrete export methods (shared by all forms) ----------

    toYAML(formData: ComputedData, ctx: ExportContext): string {
        const configObject = this.buildDesignVerificationObject(formData, ctx);
        const yamlBody = yaml.dump(configObject, {
            lineWidth: 120,
            forceQuotes: true,
            quotingType: '"',
        });
        return this.prependYamlHeader(yamlBody);
    }

    toJSON(formData: ComputedData, ctx: ExportContext): string {
        const body = JSON.stringify(this.buildConfig(formData, ctx), null, 2);
        return this.prependRawHeader(body);
    }

    toXML(formData: ComputedData, ctx: ExportContext): string {
        const body = this.objectToXml(this.buildConfig(formData, ctx));
        return this.prependXmlHeader(body);
    }

    toCSV(formData: ComputedData, ctx: ExportContext): string {
        const flat = this.flattenForCsv(this.buildConfig(formData, ctx));
        const headerRow = Object.keys(flat).join(",");
        const dataRow = Object.values(flat).join(",");
        const body = `${headerRow}\n${dataRow}`;
        return this.prependRawHeader(body);
    }

    /**
     * Convenience method: choose format at runtime.
     */
    export(format: ExportFormat, formData: ComputedData, ctx: ExportContext): string {
        switch (format) {
        case "yaml":
            return this.toYAML(formData, ctx);
        case "json":
            return this.toJSON(formData, ctx);
        case "xml":
            return this.toXML(formData, ctx);
        case "csv":
            return this.toCSV(formData, ctx);
        default:
            throw new Error(`Unsupported export format: ${format}`);
        }
    }
}
