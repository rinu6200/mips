"use client";

import * as React from "react";
import { Menu } from "@headlessui/react";
import { ChevronDownIcon, ArrowDownTrayIcon } from "@heroicons/react/24/outline";

import { ExportContext, ExportFormat } from "@/types/configurator/formConfigurator/exporterSchemas";
import { BaseConfigExporter, buildDeliveryConfiguration } from "@/utils/formConfigurator/exporter";

export default function DownloadDropdown({
  formData,
  exportContext,
  exporter
}: {
  formData: Record<string, unknown>;
  exportContext: ExportContext;
  exporter: BaseConfigExporter<any>;
}): React.JSX.Element {

  const handleDownload = (format: ExportFormat) => {
    const content = exporter.export(format, formData, exportContext);
    const { Customer, Project, IPBlock, IP, ConfigDescriptor } =
      buildDeliveryConfiguration(exportContext);
    const baseName = `${Customer}.${Project}.${IPBlock}.${IP}.${ConfigDescriptor}`;
    // const baseName = `configuration-${Date.now()}`;
    downloadFile(`${baseName}.${format}`, content, "text/plain");
  };


  return (
    <Menu as="div" className="relative inline-block text-left">
      <Menu.Button
        className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-neutral-800 bg-neutral-800 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-neutral-900 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary dark:border-neutral-400 dark:bg-neutral-200 dark:text-neutral-900 dark:hover:bg-neutral-300 dark:hover:shadow-md"
      >
        <ArrowDownTrayIcon className="h-5 w-5" />
        Download Configuration
        <ChevronDownIcon className="h-4 w-4 opacity-80" />
      </Menu.Button>

      <Menu.Items
        className="absolute right-0 mt-2 w-40 origin-top-right rounded-md border border-border bg-card shadow-lg z-50"
      >
        <div className="py-1">
          <Menu.Item>
            {({ active }) => (
              <button
                onClick={() => handleDownload("yaml")}
                className={`block w-full text-left px-4 py-2 text-sm text-foreground ${active ? "bg-neutral-100 dark:bg-neutral-200" : "hover:bg-neutral-100 dark:hover:bg-neutral-200"
                  }`}
              >
                YAML
              </button>
            )}
          </Menu.Item>

          <Menu.Item>
            {({ active }) => (
              <button
                onClick={() => handleDownload("json")}
                className={`block w-full text-left px-4 py-2 text-sm text-foreground ${active ? "bg-neutral-100 dark:bg-neutral-200" : "hover:bg-neutral-100 dark:hover:bg-neutral-200"
                  }`}
              >
                JSON
              </button>
            )}
          </Menu.Item>

          <Menu.Item>
            {({ active }) => (
              <button
                onClick={() => handleDownload("csv")}
                className={`block w-full text-left px-4 py-2 text-sm text-foreground ${active ? "bg-neutral-100 dark:bg-neutral-200" : "hover:bg-neutral-100 dark:hover:bg-neutral-200"
                  }`}
              >
                CSV
              </button>
            )}
          </Menu.Item>

          <Menu.Item>
            {({ active }) => (
              <button
                onClick={() => handleDownload("xml")}
                className={`block w-full text-left px-4 py-2 text-sm text-foreground ${active ? "bg-neutral-100 dark:bg-neutral-200" : "hover:bg-neutral-100 dark:hover:bg-neutral-200"
                  }`}
              >
                XML
              </button>
            )}
          </Menu.Item>
        </div>
      </Menu.Items>
    </Menu>
  );
}

// ---------- Helpers ----------
function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();

  URL.revokeObjectURL(url);
}

