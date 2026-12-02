"use client";

import React from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import AdminPanel from "@/components/AdminPanel";

export default function AdminWithDashboard() {
  return (
    <DashboardLayout>
      <div className="px-4 sm:px-6 lg:px-8 py-6">
        <AdminPanel />
      </div>
    </DashboardLayout>
  );
}
