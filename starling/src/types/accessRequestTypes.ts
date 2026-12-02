export type NoSiteIdOption = "evaluate" | "other" | null;

export interface FormState {
  siteId: string;
  projectId: string;
  accessDescription: string; // YES Site ID flow
  evaluateDescription: string; // NO Site ID flow (option 1)
  otherDescription: string; // NO Site ID flow (option 2)
  companyInstitutionName: string;
  companyInstitutionWebsite: string;
  product: string;
}
