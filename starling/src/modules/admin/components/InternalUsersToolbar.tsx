"use client";

import React from "react";
import { Search } from "lucide-react";
import { Input, Select, Button, Flex } from "@/components/ui";

interface InternalUsersToolbarProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedRole: string;
  setSelectedRole: (role: string) => void;
  selectedDepartment: string;
  setSelectedDepartment: (dept: string) => void;
  selectedStatus: string;
  setSelectedStatus: (status: string) => void;
}

export function InternalUsersToolbar({
  searchQuery,
  setSearchQuery,
  selectedRole,
  setSelectedRole,
  selectedDepartment,
  setSelectedDepartment,
  selectedStatus,
  setSelectedStatus,
}: InternalUsersToolbarProps) {
  return (
    <Flex direction="column" className="md:flex-row gap-3 mb-6 items-center">
      <Input
        icon={Search}
        placeholder="Search users"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        containerClassName="w-full md:w-64 max-w-sm shrink-0 mt-2.5"
      />
      <Flex align="center" gap="sm" className="overflow-x-auto no-scrollbar w-full pl-1 py-1">
        <Select
          value={selectedRole}
          onValueChange={setSelectedRole}
          options={[
            { label: "Role", value: "All" },
            { label: "Admin", value: "Admin" },
            { label: "Manager", value: "Manager" },
            { label: "Project Lead", value: "Project Lead" },
            { label: "Viewer", value: "Viewer" },
          ]}
          className="shrink-0 font-medium"
        />
        <Select
          value={selectedDepartment}
          onValueChange={setSelectedDepartment}
          options={[
            { label: "Department", value: "All" },
            { label: "Engineering", value: "Engineering" },
            { label: "Support", value: "Support" },
            { label: "Product Management", value: "Product Management" },
            { label: "Sales", value: "Sales" },
          ]}
          className="shrink-0 font-medium"
        />
        <Select
          value={selectedStatus}
          onValueChange={setSelectedStatus}
          options={[
            { label: "Status", value: "All" },
            { label: "Active", value: "Active" },
            { label: "Inactive", value: "Inactive" },
          ]}
          className="shrink-0 font-medium"
        />

        <Button variant="primary" className="ml-auto shrink-0 whitespace-nowrap">
          Invite New User
        </Button>
      </Flex>
    </Flex>
  );
}
