"use client";

import React, { useState } from "react";
import { MoreVertical } from "lucide-react";
import { DataTable } from "@/components/ui/DataTable/DataTable";
import { Badge, Dropdown, Button, Title, Flex } from "@/components/ui";

interface IPRestriction {
  id: string;
  ipAddress: string;
  description: string;
  status: "Active" | "Inactive";
  createdDate: string;
}

const MOCK_IPS: IPRestriction[] = [
  { id: "1", ipAddress: "192.168.1.1/32", description: "Corporate VPN Gateway", status: "Active", createdDate: "Apr 27, 2025" },
  { id: "2", ipAddress: "10.0.0.0/8", description: "Internal Server Range", status: "Active", createdDate: "Apr 26, 2025" },
  { id: "3", ipAddress: "203.0.113.15", description: "Legacy Support Center", status: "Inactive", createdDate: "Apr 20, 2025" },
];

export function IPRestrictionsTab() {
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

  const handleSelectRow = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const handleSelectAll = () => {
    setSelectedIds(prev =>
      prev.length === MOCK_IPS.length ? [] : MOCK_IPS.map(ip => ip.id)
    );
  };

  const handleSort = (key: string) => {
    setSortConfig(prev => {
      if (prev?.key === key) {
        return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
      }
      return { key, direction: "asc" };
    });
  };

  const columns = [
    { label: "IP Address", key: "ipAddress", sortable: true, render: (ip: IPRestriction) => <span className="font-semibold text-neutral-800">{ip.ipAddress}</span> },
    { label: "Description", key: "description", sortable: true },
    {
      label: "Status",
      key: "status",
      sortable: true,
      render: (ip: IPRestriction) => (
        <Badge variant={ip.status === "Active" ? "success" : "neutral"}>
          {ip.status}
        </Badge>
      )
    },
    { label: "Created Date", key: "createdDate", sortable: true },
  ];

  return (
    <div>
      <Flex justify="between" align="center" className="mb-6">
        <Title level={4}></Title>
        <Button variant="primary">
          Add IP Restriction
        </Button>
      </Flex>

      <DataTable
        shadow
        noBorder
        data={MOCK_IPS}
        columns={columns}
        selectedIds={selectedIds}
        onSelectRow={handleSelectRow}
        onSelectAll={handleSelectAll}
        onSort={handleSort}
        sortConfig={sortConfig}
        actions={(ip) => (
          <Dropdown
            trigger={<Button variant="ghost" size="sm" icon={MoreVertical} />}
            items={[
              { label: "Edit Restriction", onClick: () => { } },
              { label: "Deactivate", onClick: () => { } },
              { label: "Delete", variant: "danger", onClick: () => { } },
            ]}
          />
        )}
        pagination={{
          currentPage,
          totalPages: Math.ceil(MOCK_IPS.length / itemsPerPage),
          totalItems: MOCK_IPS.length,
          itemsPerPage,
          setPage: setCurrentPage,
          setItemsPerPage: (val) => {
            setItemsPerPage(val);
            setCurrentPage(1);
          },
        }}
      />
    </div>
  );
}
