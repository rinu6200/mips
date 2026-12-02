export interface LicenseSpecs {
    duration: string;
    quantity: string;
    type: string;
    use: string;
}

export const SPECIAL_METAWARE_EVAL_PRODUCT_OPTIONAL_LABELS = [
    "MetaWare Development Toolkit (8112-0)",
    "MetaWare EV Development Toolkit (C074-0)",
    "ARC MetaWare MX Toolkit (H274-0)",
];

export const SPECIAL_METAWARE_EVAL_PRODUCT_NODE_LOCKED_LABELS = [
    "ASIP Programmer for VPU_Orin",
    "ASIP Programmer for VPU_Thor",
    "MetaWare Aurix Toolkit",
];

export const isSpecialMetaWareEvalProduct = (prod: string): boolean => {
    const p = (prod || "").trim();
    return SPECIAL_METAWARE_EVAL_PRODUCT_OPTIONAL_LABELS.some(item => p.includes(item));
};

const isNodeLockedMetaWareEvalProduct = (prod: string): boolean => {
    const p = (prod || "").trim();
    return SPECIAL_METAWARE_EVAL_PRODUCT_NODE_LOCKED_LABELS.some(item => p.includes(item));
};

export const getJiraLicenseTypeValue = (prod: string): "Uncounted Node-Locked" | "Network/Floating" => {
    const p = (prod || "").trim();
    if (isSpecialMetaWareEvalProduct(p)) {
        return "Uncounted Node-Locked";
    }

    const specs = getLicenseSpecs(p);
    return specs.type.startsWith("Uncounted Node-Locked") ? "Uncounted Node-Locked" : "Network/Floating";
};

export const getLicenseTypeOptionsForProduct = (prod: string): string[] => {
    const p = (prod || "").trim();
    if (!p) return ["Uncounted Node-Locked"];
    if (isSpecialMetaWareEvalProduct(p)) {
        return ["Uncounted Node-Locked", "Network/Floating"];
    }

    return [getJiraLicenseTypeValue(p)];
};

/**
 * Common logic to determine license specifications based on product name.
 * Used in both ticket creation and ticket details view.
 */
export const getLicenseSpecs = (prod: string): LicenseSpecs => {
    const p = (prod || "").trim();
    const duration = (p.includes("ARC nSIM") || p.includes("nSIM Free"))
        ? "365 days"
        : p.includes("MetaWare Aurix Toolkit")
            ? "180 days"
            : "30 days";
    const quantity = "1";
    const isNodeLocked = isNodeLockedMetaWareEvalProduct(p);
    const type = isNodeLocked ? "Uncounted Node-Locked" : "Single-site floating network license";
    const use = "Evaluation use";
    return { duration, quantity, type, use };
};
