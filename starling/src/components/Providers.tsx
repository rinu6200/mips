"use client";

import MsalProviderWrapper from "@/app/msal/MsalProviderWrapper";
import { ToastProvider } from "@/components/ui/Toast/Toast";
import { JiraProvider } from "@/context/JiraContext";
import QueryProvider from "../config/QueryProvider";
import { ThemeProvider } from '@/context/ThemeContext';
import { DatadogUserSync } from "./DatadogUserSync";
import { UploadProvider } from "@/context/UploadContext";
import { ExportProvider } from "@/context/ExportContext";

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <QueryProvider>
          <MsalProviderWrapper>
            <JiraProvider>
              <UploadProvider>
                <ExportProvider>
                  <DatadogUserSync />
                  {children}
                </ExportProvider>
              </UploadProvider>
            </JiraProvider>
          </MsalProviderWrapper>
        </QueryProvider>
      </ToastProvider>
    </ThemeProvider >
  );
}
