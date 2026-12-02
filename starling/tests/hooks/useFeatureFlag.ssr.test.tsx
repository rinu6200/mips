/** @jest-environment node */

import React from "react";
import { renderToString } from "react-dom/server";
import { useFeatureFlag } from "@/hooks/useFeatureFlag";

function FeatureFlagProbe() {
  const { enabled, loading } = useFeatureFlag("server-rendered");
  return <span>{`${enabled}:${loading}`}</span>;
}

describe("useFeatureFlag during server rendering", () => {
  it("uses an empty cache when window is unavailable", () => {
    expect(renderToString(<FeatureFlagProbe />)).toContain("false:true");
  });
});
