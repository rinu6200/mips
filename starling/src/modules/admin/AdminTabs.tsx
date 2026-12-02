"use client";

import React, { useState } from "react";
import { Tabs } from "@/components/ui/Tabs/Tabs";
import { InternalUsersTab } from "./tabs/InternalUsersTab";
import { IPRestrictionsTab } from "./tabs/IPRestrictionsTab";
import { AuditLogsTab } from "./tabs/AuditLogsTab";

const TABS = ["Internal Users", "IP Address Restrictions", "Audit Logs"];

export function AdminTabs() {
  const [activeTab, setActiveTab] = useState("Internal Users");

  return (
    <>
      <Tabs
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        variant="underline"
      />
      <div className="py-2">
        {activeTab === "Internal Users" && <InternalUsersTab />}
        {activeTab === "IP Address Restrictions" && <IPRestrictionsTab />}
        {activeTab === "Audit Logs" && <AuditLogsTab />}
      </div>
    </>
  );
}
