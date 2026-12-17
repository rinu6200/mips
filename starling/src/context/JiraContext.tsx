"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { TicketOrganization, TicketOrganizationResponse, JiraConfig } from "@/types/ticket";
import { useUserSession } from "@/hooks/useUserSession";
import { http } from "@/lib/http";
import { COMPLETE_REGISTRATION_PATH } from "@/lib/registrationGate";

interface JiraContextType {
  organizations: TicketOrganization[];
  hasAccess: boolean;
  loading: boolean;
  configLoading: boolean;
  organizationLoading: boolean;
  error: string | null;
  sessionToken: string | null;
  refreshAccess: () => Promise<void>;
  config: JiraConfig | null;
}

const JiraContext = createContext<JiraContextType | undefined>(undefined);

export function JiraProvider({ children }: { children: React.ReactNode }) {
  const [organizations, setOrganizations] = useState<TicketOrganization[]>([]);
  const [hasAccess, setHasAccess] = useState(false);
  const [loading, setLoading] = useState(true);

  // These 2 states are made to manage the UI's loading state based on the use of config and organization data
  const [configLoading, setConfigLoading] = useState(true);
  const [organizationLoading, setOrganizationLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<JiraConfig | null>(null);
  const { user, loading: sessionLoading, sessionToken } = useUserSession();

  const fetchOrganization = useCallback(async () => {
    // Don't fetch if still loading session or if user is default/anonymous
    if (sessionLoading) {
      return;
    }

    // If user is not logged in yet, or is restricted to the registration page
    // (the backend refuses these calls until registration is complete), don't fetch but stop loading
    const onRegistrationPage =
      typeof window !== "undefined" && window.location.pathname.startsWith(COMPLETE_REGISTRATION_PATH);
    if (!user || onRegistrationPage) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      setOrganizationLoading(true);
      setConfigLoading(true);

      const organizationPromise = http.get(
        `/api/jira/organization`
      ).then(async (orgResponse) => {
        if (orgResponse.status === 403) {
          setHasAccess(false);
          setOrganizations([]);
          return;
        }

        if (orgResponse.ok) {
          const orgData: TicketOrganizationResponse =
            await orgResponse.json();

          if (orgData.success && orgData.organizations) {
            setOrganizations(orgData.organizations);
            setHasAccess(orgData.organizations.length > 0);
          }
        }
      }).finally(() => {
        setOrganizationLoading(false);
      });

      const configPromise = http.get(
        `/api/jira/config`
      ).then(async (configResponse) => {
        if (configResponse.ok) {
          const configData = await configResponse.json();

          if (configData) {
            setConfig(configData);
          }
        }
      }).finally(() => {
        setConfigLoading(false);
      });

      await Promise.all([
        organizationPromise,
        configPromise,
      ]);

    } catch (err: any) {
      console.error("Jira Access Check Error:", err);
      setHasAccess(false);
      setOrganizations([]);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [sessionLoading, user?.username]);

  useEffect(() => {
    fetchOrganization();
  }, [fetchOrganization]);

  return (
    <JiraContext.Provider value={{
      organizations,
      hasAccess,
      loading,
      configLoading,
      organizationLoading,
      error,
      sessionToken,
      refreshAccess: fetchOrganization,
      config
    }}>
      {children}
    </JiraContext.Provider>
  );
}

export function useJira() {
  const context = useContext(JiraContext);
  if (context === undefined) {
    throw new Error("Must be used within a Provider");
  }
  return context;
}
