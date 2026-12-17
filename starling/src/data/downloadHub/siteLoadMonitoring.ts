import { RUM_ACTION_EVENTS } from "@/config/constants";
import { trackDatadogAction } from "@/lib/datadog";

type PendingSiteLoad = {
  siteId: string;
  startedAt: number;
};

let pendingSiteLoad: PendingSiteLoad | null = null;

function reportSiteLoad(outcome: "success" | "error" | "cancelled") {
  if (!pendingSiteLoad) return;

  const { siteId, startedAt } = pendingSiteLoad;
  pendingSiteLoad = null;
  trackDatadogAction(RUM_ACTION_EVENTS.DOWNLOAD_HUB_SITE_LOAD, {
    site_id: siteId,
    milestone: "first_content",
    outcome,
    duration_ms: performance.now() - startedAt,
  });
}

export function startSiteLoad(siteId: string) {
  reportSiteLoad("cancelled");
  pendingSiteLoad = { siteId, startedAt: performance.now() };
}

export function finishSiteLoad(siteId: string, outcome: "success" | "error") {
  if (pendingSiteLoad?.siteId !== siteId) return;
  reportSiteLoad(outcome);
}

export function cancelSiteLoad() {
  reportSiteLoad("cancelled");
}
