"use client";

import React, { useState, useMemo } from "react";
import { Search } from "lucide-react";
import { DataTable } from "@/components/ui/DataTable/DataTable";
import { Badge, Input, Select, Title, Flex } from "@/components/ui";

interface AuditLog {
  id: string;
  user: string;
  action: string;
  module: string;
  timestamp: string;
  ipAddress: string;
}

const MOCK_LOGS: AuditLog[] = [
  { id: "1", user: "Kurt Martin", action: "User Login", module: "Authentication", timestamp: "Apr 27, 2025 14:32:01", ipAddress: "192.168.1.55" },
  { id: "2", user: "Emily Chen", action: "Created Product", module: "Products", timestamp: "Apr 27, 2025 10:15:22", ipAddress: "10.0.0.12" },
  { id: "3", user: "System", action: "Automated Backup", module: "System", timestamp: "Apr 27, 2025 00:00:00", ipAddress: "localhost" },
  { id: "4", user: "Robert Lee", action: "Deleted Ticket", module: "Tickets", timestamp: "Apr 26, 2025 16:45:10", ipAddress: "192.168.1.101" },
];

export function AuditLogsTab() {
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState("All");
  const [selectedAction, setSelectedAction] = useState("All");
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

  const filteredLogs = useMemo(() => {
    let result = [...MOCK_LOGS];
    if (searchQuery) {
      result = result.filter(log =>
        log.user.toLowerCase().includes(searchQuery.toLowerCase()) ||
        log.action.toLowerCase().includes(searchQuery.toLowerCase()) ||
        log.module.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }
    if (selectedUser !== "All") result = result.filter(log => log.user === selectedUser);
    return result;
  }, [searchQuery, selectedUser]);

  const handleSort = (key: string) => {
    setSortConfig(prev => {
      if (prev?.key === key) {
        return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
      }
      return { key, direction: "asc" };
    });
  };

  const columns = [
    { label: "User", key: "user", sortable: true, render: (log: AuditLog) => <span className="font-semibold text-neutral-800">{log.user}</span> },
    { label: "Action", key: "action", sortable: true },
    {
      label: "Module",
      key: "module",
      sortable: true,
      render: (log: AuditLog) => (
        <Badge variant="neutral">
          {log.module}
        </Badge>
      )
    },
    { label: "Timestamp", key: "timestamp", sortable: true, render: (log: AuditLog) => <span className="font-mono text-xs">{log.timestamp}</span> },
    { label: "IP Address", key: "ipAddress", sortable: true, render: (log: AuditLog) => <span className="font-mono text-xs">{log.ipAddress}</span> },
  ];

  return (
    <div>

      <Flex direction="column" className="md:flex-row gap-3 mb-6 items-center">
        <Input
          icon={Search}
          placeholder="Search logs"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          containerClassName="w-full md:w-64 max-w-sm shrink-0 mt-2.5"
        />
        <Flex align="center" gap="sm" className="overflow-x-auto no-scrollbar w-full pl-1 py-1">
          <Select
            value={selectedUser}
            onValueChange={setSelectedUser}
            options={[
              { label: "All Users", value: "All" },
              { label: "Kurt Martin", value: "Kurt Martin" },
              { label: "Emily Chen", value: "Emily Chen" },
              { label: "Robert Lee", value: "Robert Lee" },
            ]}
            className="shrink-0 font-medium"
          />
          <Select
            value={selectedAction}
            onValueChange={setSelectedAction}
            options={[
              { label: "All Actions", value: "All" },
              { label: "Login", value: "Login" },
              { label: "Created", value: "Created" },
              { label: "Deleted", value: "Deleted" },
            ]}
            className="shrink-0 font-medium"
          />
        </Flex>
      </Flex>

      <DataTable
        shadow
        noBorder
        data={filteredLogs}
        columns={columns}
        onSort={handleSort}
        sortConfig={sortConfig}
        pagination={{
          currentPage,
          totalPages: Math.ceil(filteredLogs.length / itemsPerPage),
          totalItems: filteredLogs.length,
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
