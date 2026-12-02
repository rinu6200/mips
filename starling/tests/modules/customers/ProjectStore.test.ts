jest.mock('@/modules/customers/mockData', () => ({
  MOCK_PROJECTS: [
    { id: 'mock-1', name: 'Mock Project 1' },
    { id: 'mock-2', name: 'Mock Project 2' },
  ],
}));

import { getProjects, addProject, isCustomerUpdated, resetProjects } from '@/modules/customers/projectStore';

describe('ProjectStore Module', () => {
  beforeEach(() => {
    resetProjects();
  });

  it('initializes with mock projects', () => {
    const projects = getProjects();
    expect(projects.length).toBeGreaterThan(0);
    expect(isCustomerUpdated('cust-123')).toBe(false);
  });

  it('adds a new project and marks customer as updated', () => {
    const initialCount = getProjects().length;
    addProject(
      {
        id: 'new-proj-1',
        name: 'New Custom Project',
        description: 'Testing store',
        status: 'Active',
      } as any,
      'cust-123'
    );

    const updated = getProjects();
    expect(updated.length).toBe(initialCount + 1);
    expect(updated[0].id).toBe('new-proj-1');
    expect(isCustomerUpdated('cust-123')).toBe(true);
    expect(isCustomerUpdated('cust-other')).toBe(false);

    // Test addProject without customerId
    addProject({
      id: 'new-proj-without-cust',
      name: 'No Customer Project',
    } as any);
    expect(getProjects()[0].id).toBe('new-proj-without-cust');
  });

  it('resets projects and tracked updated customer ids', () => {
    addProject({ id: 'temp-proj' } as any, 'cust-456');
    expect(isCustomerUpdated('cust-456')).toBe(true);

    resetProjects();
    expect(isCustomerUpdated('cust-456')).toBe(false);
    expect(getProjects().some((p) => p.id === 'temp-proj')).toBe(false);
  });
});
