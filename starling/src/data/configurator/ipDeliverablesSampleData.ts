import type { IpDeliverableRow } from '@/types/configurator/configStudio/ipDeliverablesTypes';

/**
 * Stable project ids for mocked deliverable rows only (aligned with former registry ids).
 * Replace when IP deliverables are loaded from an API.
 */
const SAMPLE_PROJECT_ID: Record<string, string> = {
  C6: 'a1000001-0001-4000-8000-000000000001',
  'Project 1': 'a1000001-0001-4000-8000-000000000002',
  'Project Extra Long Name Here': 'a1000001-0001-4000-8000-000000000003',
  'Acme SoC': 'a1000001-0001-4000-8000-000000000004',
  Lab: 'a1000001-0001-4000-8000-000000000005',
};

function pid(projectName: string): string {
  const id = SAMPLE_PROJECT_ID[projectName];
  /* istanbul ignore next */
  if (!id) {
    throw new Error(`Unknown sample project name for deliverables mock: ${projectName}`);
  }
  return id;
}

/** Placeholder rows until IP deliverables are loaded from an API */
export const IP_DELIVERABLES_SAMPLE_DATA: IpDeliverableRow[] = [
  {
    id: 'd1',
    project: 'C6',
    projectId: pid('C6'),
    ipSoc: 'I8500',
    configName: '4C_4T_2I_1ML2',
    configurationId: 'a1b2c3d4-e5f6-4789-a012-345678901234',
    author: 'A. Chen',
    submittedAt: '2024-08-12T10:00:00.000Z',
    status: 'Ready',
    deliverableName: 'i8500_rtl_bundle_v3.zip',
  },
  {
    id: 'd2',
    project: 'Project 1',
    projectId: pid('Project 1'),
    ipSoc: 'M8500',
    configName: '2C_2T_1I',
    author: 'B. Kumar',
    submittedAt: '2024-09-01T14:30:00.000Z',
    status: 'Pending',
    deliverableName: 'm8500_constraints.sdc',
  },
  {
    id: 'd3',
    project: 'Acme SoC',
    projectId: pid('Acme SoC'),
    ipSoc: 'RavenDrive',
    configName: 'full_soc_v2',
    author: 'C. Patel',
    submittedAt: '2024-09-15T09:15:00.000Z',
    status: 'Ready',
    deliverableName: 'raven_drive_docs.pdf',
  },
  {
    id: 'd4',
    project: 'Lab',
    projectId: pid('Lab'),
    ipSoc: 'I8500',
    configName: 'lab_vectors',
    author: 'A. Chen',
    submittedAt: '2024-10-02T16:45:00.000Z',
    status: 'Failed',
    deliverableName: 'lab_test_vectors.tar.gz',
  },
  {
    id: 'd5',
    project: 'Project Extra Long Name Here',
    projectId: pid('Project Extra Long Name Here'),
    ipSoc: 'M8500',
    configName: 'signoff_main',
    author: 'D. Nguyen',
    submittedAt: '2024-10-20T11:00:00.000Z',
    status: 'Archived',
    deliverableName: 'signoff_report.xlsx',
  },
  {
    id: 'd6',
    project: 'C6',
    projectId: pid('C6'),
    ipSoc: 'RavenDrive',
    configName: 'rd_grid_a',
    author: 'E. Rossi',
    submittedAt: '2024-11-05T08:20:00.000Z',
    status: 'Ready',
    deliverableName: 'rd_floorplan.def',
  },
  ...Array.from({ length: 14 }, (_, i) => {
    const project = (['C6', 'Lab', 'Acme SoC', 'Project 1'] as const)[i % 4];
    return {
      id: `d${7 + i}`,
      project,
      projectId: pid(project),
      ipSoc: (['I8500', 'M8500', 'RavenDrive'] as const)[i % 3],
      configName: `cfg_${7 + i}`,
      author: ['A. Chen', 'B. Kumar', 'C. Patel', 'D. Nguyen'][i % 4],
      submittedAt: new Date(2024, (i % 11) + 1, (i % 26) + 1, 12, 0, 0).toISOString(),
      status: (['Ready', 'Pending', 'Failed', 'Archived'] as const)[i % 4],
      deliverableName: `artifact_${7 + i}.zip`,
    };
  }),
];
