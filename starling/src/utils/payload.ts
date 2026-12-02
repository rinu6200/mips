import { FormState, NoSiteIdOption } from "../types/accessRequestTypes";

export const buildAccessRequestPayload = (
  hasSiteId: boolean | null,
  formState: FormState,
  noSiteIdOption: NoSiteIdOption,
  user?: any
) => {
  const payload: any = {
    hasSiteId,
    companyInstitutionName: formState.companyInstitutionName,
    companyInstitutionWebsite: formState.companyInstitutionWebsite,
    product: formState.product,
    requester: {
      email: user?.email || user?.user?.email || "",
      name: user?.displayName || user?.name || "",
      title: user?.title || user?.jobTitle || ""
    },
  };

  if (hasSiteId === true) {
    payload.siteId = formState.siteId;
    if (formState.projectId?.trim()) {
      payload.projectId = formState.projectId;
    }
    payload.accessDescription = formState.accessDescription;
  } else if (hasSiteId === false) {
    payload.noSiteIdOption = noSiteIdOption;
    if (noSiteIdOption === "evaluate") {
      payload.evaluateDescription = formState.evaluateDescription;
    } else {
      payload.otherDescription = formState.otherDescription;
    }
  }

  return payload;
};
