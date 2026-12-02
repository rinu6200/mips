/**
 * Simple in-memory project store shared between tabs/pages within the session.
 * This mimics a real API store without requiring backend changes.
 */

import { Project, MOCK_PROJECTS } from "./mockData";

export interface ProjectWithMeta extends Project {
  isNew?: boolean;
}

// Initialize project list from mock data
let projectList: ProjectWithMeta[] = [...MOCK_PROJECTS];

// Track which customers have had a project added this session
const updatedCustomerIds = new Set<string>();

export function getProjects(): ProjectWithMeta[] {
  return projectList;
}

export function addProject(project: ProjectWithMeta, customerId?: string): void {
  projectList = [project, ...projectList];
  if (customerId) {
    updatedCustomerIds.add(customerId);
  }
}

export function isCustomerUpdated(customerId: string): boolean {
  return updatedCustomerIds.has(customerId);
}

export function resetProjects(): void {
  projectList = [...MOCK_PROJECTS];
  updatedCustomerIds.clear();
}
