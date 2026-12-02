"use client";

import React, { useState, useMemo } from "react";
import { InternalUsersToolbar } from "../components/InternalUsersToolbar";
import { DataTable } from "@/components/ui/DataTable/DataTable";
import { Badge, Avatar, Dropdown, Button } from "@/components/ui";
import { MoreVertical } from "lucide-react";

export interface InternalUser {
  id: string;
  name: string;
  initials: string;
  color: string;
  email: string;
  role: string;
  department: string;
  status: "Active" | "Inactive";
  lastLogin: string;
}

const MOCK_INTERNAL_USERS: InternalUser[] = [
  { id: "1", initials: "KM", color: "bg-[#b8860b]", name: "Kurt Martin", email: "kurt@mips.com", role: "Admin", department: "Engineering", status: "Active", lastLogin: "Apr 27, 2025" },
  { id: "2", initials: "MJ", color: "bg-[#2e8b57]", name: "Me", email: "matt.johnson@mips.com", role: "Admin", department: "Support", status: "Active", lastLogin: "Apr 27, 2025" },
  { id: "3", initials: "RL", color: "bg-[#8b4513]", name: "Robert Lee", email: "robert.lee@mips.com", role: "Project Lead", department: "Engineering", status: "Active", lastLogin: "Apr 27, 2025" },
  { id: "4", initials: "EC", color: "bg-[#4169e1]", name: "Emily Chen", email: "emily.chen@mips.com", role: "Project Lead", department: "Support", status: "Active", lastLogin: "Apr 27, 2025" },
  { id: "5", initials: "MW", color: "bg-[#483d8b]", name: "Michael Wong", email: "michael.wong@mips.com", role: "Manager", department: "Engineering", status: "Active", lastLogin: "Apr 27, 2025" },
  { id: "6", initials: "SG", color: "bg-[#2f4f4f]", name: "Sam Grove", email: "sam@mips.com", role: "Admin", department: "Product Management", status: "Active", lastLogin: "Apr 27, 2025" },
  { id: "7", initials: "DC", color: "bg-[#c71585]", name: "David Chen", email: "david.chen@mips.com", role: "Manager", department: "Product Management", status: "Active", lastLogin: "Apr 27, 2025" },
  { id: "8", initials: "JL", color: "bg-[#556b2f]", name: "Jessica Lee", email: "jessica.lee@mips.com", role: "Viewer", department: "Sales", status: "Inactive", lastLogin: "Apr 27, 2025" },
  ...Array.from({ length: 15 }).map((_, i) => ({
    id: `9${i}`,
    initials: "U",
    color: "bg-[#808080]",
    name: `User ${i + 9}`,
    email: `user${i + 9}@mips.com`,
    role: "Viewer",
    department: "Sales",
    status: "Active" as const,
    lastLogin: "Apr 27, 2025"
  }))
];

export function InternalUsersTab() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRole, setSelectedRole] = useState("All");
  const [selectedDepartment, setSelectedDepartment] = useState("All");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const filteredUsers = useMemo(() => {
    let result = [...MOCK_INTERNAL_USERS];

    if (searchQuery) {
      result = result.filter(u => u.name.toLowerCase().includes(searchQuery.toLowerCase()) || u.email.toLowerCase().includes(searchQuery.toLowerCase()));
    }
    if (selectedRole !== "All") result = result.filter(u => u.role === selectedRole);
    if (selectedDepartment !== "All") result = result.filter(u => u.department === selectedDepartment);
    if (selectedStatus !== "All") result = result.filter(u => u.status === selectedStatus);

    if (sortConfig) {
      result.sort((a: any, b: any) => {
        const aVal = String(a[sortConfig.key]).toLowerCase();
        const bVal = String(b[sortConfig.key]).toLowerCase();
        if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
        if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
        return 0;
      });
    }

    return result;
  }, [searchQuery, selectedRole, selectedDepartment, selectedStatus, sortConfig]);

  const paginatedUsers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredUsers.slice(start, start + itemsPerPage);
  }, [filteredUsers, currentPage, itemsPerPage]);

  const handleSelectRow = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const handleSelectAll = () => {
    setSelectedIds(prev =>
      prev.length === paginatedUsers.length
        ? []
        : paginatedUsers.map((u) => u.id)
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
    {
      label: "Name",
      key: "name",
      sortable: true,
      render: (u: InternalUser) => (
        <div className="flex items-center gap-3">
          <Avatar initials={u.initials} size="sm" backgroundColor={u.color.replace('bg-[', '').replace(']', '')} />
          <span className="font-semibold text-neutral-800">{u.name}</span>
        </div>
      )
    },
    { label: "Email", key: "email", sortable: true },
    { label: "Role", key: "role", sortable: true },
    { label: "Department", key: "department", sortable: true },
    {
      label: "Status",
      key: "status",
      sortable: true,
      render: (u: InternalUser) => (
        <Badge variant={u.status === "Active" ? "success" : "neutral"}>
          {u.status}
        </Badge>
      )
    },
    { label: "Last Login", key: "lastLogin", sortable: true },
  ];

  return (
    <div>
      <InternalUsersToolbar
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedRole={selectedRole}
        setSelectedRole={setSelectedRole}
        selectedDepartment={selectedDepartment}
        setSelectedDepartment={setSelectedDepartment}
        selectedStatus={selectedStatus}
        setSelectedStatus={setSelectedStatus}
      />

      <DataTable
        shadow
        noBorder
        data={paginatedUsers}
        columns={columns}
        selectedIds={selectedIds}
        onSelectRow={handleSelectRow}
        onSelectAll={handleSelectAll}
        onSort={handleSort}
        sortConfig={sortConfig}
        actions={(u) => (
          <Dropdown
            trigger={<Button variant="ghost" size="sm" icon={MoreVertical} />}
            items={[
              { label: "Edit User", onClick: () => { } },
              { label: "Reset Password", onClick: () => { } },
              { label: "Deactivate", variant: "danger", onClick: () => { } },
            ]}
          />
        )}
        pagination={{
          currentPage,
          totalPages: Math.ceil(filteredUsers.length / itemsPerPage),
          totalItems: filteredUsers.length,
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
