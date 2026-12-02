
// export interface Customer {
//   id: string;
//   name: string;
//   status: string;
//   about: string;
//   supportType: string;
//   industry: string;
//   customerSince: string;
//   primaryContact: string;
//   location: string;
//   allowedIPs: string;
// }

// export interface CustomerSummary {
//   productsLicensed: number;
//   activeProjects: number;
//   activeTickets: number;
//   activeUsers: number;
//   renewalsUpcoming: number;
// }

// export interface Activity {
//   id: string;
//   user: string;
//   avatar: string;
//   activity: string;
//   timestamp: string;
// }

// export interface Alert {
//   id: string;
//   type: 'user' | 'project' | 'alert';
//   title: string;
//   description: string;
//   icon: string;
// }

// export interface MonthlyInsights {
//   downloads: number;
//   uniqueUsers: number;
//   totalPlatformTime: string;
//   month: string;
// }

// export interface CustomerUser {
//   id: string;
//   username: string;
//   name: string;
//   lastEngaged: string;
//   role: string;
//   status: string;
//   avatar: string;
// }

export interface Project {
  id: string;
  name: string;
  description: string;
  users: number;
  activeTickets: number;
  status: string;
}

// export interface Ticket {
//   id: string;
//   priority: 'Urgent' | 'High' | 'Medium' | 'Low';
//   subject: string;
//   project: string;
//   status: string;
//   assignee: {
//     name: string;
//     avatar?: string;
//   };
// }

// export interface License {
//   id: string;
//   product: string;
//   licenseType: string;
//   users: number;
//   expiration: string;
//   linkedProjects: string[];
// }

// export interface ContractDetails {
//   masterAgreement: string;
//   billingContact: string;
//   technicalContact: string;
//   specialTerms: string;
//   restrictions: string;
// }

// export interface Renewal {
//   id: string;
//   date: string;
//   description: string;
//   amount?: string;
// }

// export const MOCK_CUSTOMERS: Record<string, Customer> = {
//   'aachen-university': {
//     id: 'aachen-university',
//     name: 'Aachen University',
//     status: 'Active',
//     about: 'Aachen University is a leading European research institution specializing in the development of advanced engineerin...',
//     supportType: 'Premium',
//     industry: 'Education',
//     customerSince: 'September 2020',
//     primaryContact: 'John Davis • Technical Director',
//     location: 'Basel, Switzerland',
//     allowedIPs: 'n/a',
//   }
// };

// export const MOCK_CUSTOMER_SUMMARY: CustomerSummary = {
//   productsLicensed: 8,
//   activeProjects: 14,
//   activeTickets: 3,
//   activeUsers: 24,
//   renewalsUpcoming: 2,
// };

// export const MOCK_ACTIVITIES: Activity[] = [
//   { id: '1', user: 'You', avatar: 'MJ', activity: 'Created troubleshooting guide for CPU M7800', timestamp: '12m ago' },
//   { id: '2', user: 'Emily Chen', avatar: 'EC', activity: 'Uploaded documentation for FPGA Reference D...', timestamp: '5h ago' },
//   { id: '3', user: 'David Chen', avatar: 'DC', activity: 'Updated documentation for RISCV MTI Toolchain', timestamp: '2d ago' },
// ];

// export const MOCK_ALERTS: Alert[] = [
//   { id: '1', type: 'user', title: 'New User Request', description: 'Melanie Davies has requested that Anwar Patel...', icon: 'user' },
//   { id: '2', type: 'project', title: 'New Project Request', description: 'Melanie Davies has requested a new project ent...', icon: 'project' },
//   { id: '3', type: 'alert', title: 'Advanced Security Module v2.0', description: 'Documentation complete but unpublished', icon: 'alert' },
//   { id: '4', type: 'alert', title: 'Advanced Security Module v2.0', description: 'Documentation complete but unpublished', icon: 'alert' },
// ];

// export const MOCK_INSIGHTS: MonthlyInsights = {
//   downloads: 5,
//   uniqueUsers: 7,
//   totalPlatformTime: '3hr 46min',
//   month: 'Apr 2025',
// };

// export const MOCK_USERS: CustomerUser[] = [
//   { id: '1', username: 'niklas.becker@aachen.edu', name: 'Niklas Becker', lastEngaged: 'Apr 18, 2025', role: 'Admin', status: 'Active', avatar: 'NB' },
//   { id: '2', username: 'jonas.berger@aachen.edu', name: 'Jonas Berger', lastEngaged: 'Sep 27, 2020', role: 'User', status: 'Active', avatar: 'JB' },
//   { id: '3', username: 'franziska.blum@aachen.edu', name: 'Franziska Blum', lastEngaged: 'May 8, 2025', role: 'User', status: 'Active', avatar: 'FB' },
//   { id: '4', username: 'sophia.brenner@aachen.edu', name: 'Sophia Brenner', lastEngaged: 'Feb 14, 2025', role: 'User', status: 'Active', avatar: 'SB' },
//   { id: '5', username: 'tobias.engel@aachen.edu', name: 'Tobias Engel', lastEngaged: 'Oct 6, 2024', role: 'User', status: 'Active', avatar: 'TE' },
//   { id: '6', username: 'elena.fuchs@aachen.edu', name: 'Elena Fuchs', lastEngaged: 'Feb 11, 2023', role: 'User', status: 'Active', avatar: 'EF' },
//   { id: '7', username: 'lucas.hoffmann@aachen.edu', name: 'Lucas Hoffmann', lastEngaged: 'May 10, 2025', role: 'User', status: 'Active', avatar: 'LH' },
// ];

export const MOCK_PROJECTS: Project[] = [
  { id: '1', name: 'High-Speed Bus Arbitration Simulator', description: 'Simulating complex interconnect conflicts for M6500-based designs', users: 12, activeTickets: 2, status: 'Active' },
  { id: '2', name: 'Quantum-Resilient Logic Design', description: 'Enhancing packet throughput on custom chip-network interfaces', users: 8, activeTickets: 1, status: 'Active' },
];

// export const MOCK_TICKETS: Ticket[] = [
//   { id: '1457', priority: 'Urgent', subject: 'Integration error with peripheral bus', project: 'Quantum-Resilient Logic Design', status: 'In Progress', assignee: { name: 'Me', avatar: 'MJ' } },
//   { id: '1456', priority: 'High', subject: 'Documentation discrepancy in pin diagram', project: 'Low-Power SoC Optimization Suite', status: 'Open', assignee: { name: 'Unassigned' } },
//   { id: '1452', priority: 'Medium', subject: 'Sample code compilation failure', project: 'High-Speed Bus Arbitration Simulator', status: 'Awaiting Customer', assignee: { name: 'David Chen', avatar: 'DC' } },
//   { id: '1449', priority: 'High', subject: 'Cache performance below specifications', project: 'Quantum-Resilient Logic Design', status: 'Resolved', assignee: { name: 'Michael Wong', avatar: 'MW' } },
// ];

// export const MOCK_LICENSES: License[] = [
//   { id: '1', product: 'CPU M6500', licenseType: 'Academic', users: 16, expiration: 'Sep 20, 2026', linkedProjects: ['High-Speed Bus Arbitration Simulator', 'Post-Silicon Debugger Integration'] },
//   { id: '2', product: 'FPGA Core v1.2', licenseType: 'Academic', users: 12, expiration: 'Sep 20, 2026', linkedProjects: ['MIPS-based Microcontroller Simulator', 'AI Edge Accelerator Trials'] },
//   { id: '3', product: 'SDK Toolkit v2.1', licenseType: 'Academic', users: 4, expiration: 'Sep 30, 2025', linkedProjects: ['Autonomous Lab Infrastructure Stack'] },
// ];

// export const MOCK_CONTRACT: ContractDetails = {
//   masterAgreement: '#UNI-10456-AC',
//   billingContact: 'Dr. Werner Schmidt, Finance',
//   technicalContact: 'Dr. Sophia Müller, Comp. Engineering',
//   specialTerms: 'Custom payment schedule aligned with academic funding cycle',
//   restrictions: 'No IP transfer to commercial partners without notification',
// };

// export const MOCK_RENEWALS: Renewal[] = [
//   { id: '1', date: 'Jun 15, 2025', description: 'Security Module evaluation ends' },
//   { id: '2', date: 'Sep 30, 2025', description: 'SDK Toolkit renewal ($25,000)' },
//   { id: '3', date: 'Dec 31, 2025', description: 'Network interface renewal ($12,000)' },
//   { id: '4', date: 'Sep 30, 2026', description: 'CPU M6500 Core renewal ($75,000)' },
// ];
