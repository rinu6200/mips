import { FormSchema } from "./formSchema";

export type ExportFormat = "yaml" | "json" | "xml" | "csv";

export interface DeliveryInfo {
    Customer: string;
    Project: string;
    IPBlock: string;
    IP: string;
    ReleaseIPVersion?: string;
    ConfigDescriptor: string;
    CodeName: string;
    RequestDate: string;
    JiraIdentifier: string;
    DeliveryPackageName: string;
    DeliveryRevisionTag?: string;
}

export type FrontEndEdaTool = "Cadence" | "Synopsys";

export const FRONT_END_EDA_TOOL_OPTIONS: FrontEndEdaTool[] = ["Cadence", "Synopsys"];

export interface DesignVerificationObject {
    DeliveryConfiguration: DeliveryInfo;
    FrontEndEDATool: FrontEndEdaTool;
    [ipConfigKey: string]: unknown;
}

export interface ExportContext {
    formSchema: FormSchema;
    ipId: string;
    formId: string; //TODO: Elimate this field
    projectName: string;
    configName: string;
    logoId?: string;
    customerOrganization?: string;
    releaseIpVersion?: string | number;
    ipBlock?: string;
    jiraIdentifier?: string;
    requestDate?: string;
    /** Selected on the DV submission page. */
    frontEndEdaTool?: FrontEndEdaTool;
}
