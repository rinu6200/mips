// "use client";

// import React from 'react';
// import { SolutionInsight } from './types';
// import { Card, CardContent, CardTitle, CardHeader, Space, Flex, Text, Badge, Button, Grid } from "@/components/ui";

// interface SolutionInsightsProps {
//     data?: {
//         relatedTickets: SolutionInsight[];
//         dependencies: SolutionInsight[];
//         similarTickets: SolutionInsight[];
//         relatedResources: SolutionInsight[];
//     };
// }

// const MOCK_DATA: NonNullable<SolutionInsightsProps['data']> = {
//     relatedTickets: [
//         {
//             id: '1',
//             title: 'I/O timing issues in peripheral bus initialization',
//             ticketId: '11301',
//             status: { label: 'Resolved', backgroundColor: '#10B981' },
//             product: 'CPU M6500',
//             organization: 'Quantum Devices',
//             createdAt: 'Mar 15, 2025',
//             updatedAt: 'Mar 15, 2025',
//             relationshipType: 'RELATIONSHIP',
//             contextText: 'Both issues involve peripheral bus timing during initialization. This ticket\'s solution included clock domain crossing adjustments that may apply to the current issue.'
//         },
//         {
//             id: '2',
//             title: 'FPGA clock domain crossing bug in peripheral master',
//             ticketId: '1489',
//             status: { label: 'In Progress', backgroundColor: '#8B5CF6' },
//             product: 'FPGA Core v1.2',
//             customer: 'Quantum Devices',
//             createdAt: 'Apr 29, 2025',
//             updatedAt: 'Apr 29, 2025',
//             relationshipType: 'RELATIONSHIP',
//             contextText: 'The FPGA core has a bug in clock domain crossing that affects peripheral master signals. Current ticket cannot be fully resolved until this issue is fixed since the error manifests during peripheral bus initialization.'
//         }
//     ],
//     dependencies: [
//         {
//             id: '3',
//             title: 'FPGA clock domain crossing bug in peripheral master',
//             ticketId: '1489',
//             status: { label: 'In Progress', backgroundColor: '#8B5CF6' },
//             product: 'FPGA Core v1.2',
//             customer: 'Quantum Devices',
//             createdAt: 'Apr 29, 2025',
//             updatedAt: 'Apr 29, 2025',
//             relationshipType: 'RELATIONSHIP',
//             contextText: 'The FPGA core has a bug in clock domain crossing that affects peripheral master signals. Current ticket cannot be fully resolved until this issue is fixed since the error manifests during peripheral bus initialization.'
//         }
//     ],
//     similarTickets: [
//         {
//             id: '4',
//             title: 'Peripheral initialization timing failure in CPU M7800',
//             ticketId: '1205',
//             status: { label: 'Resolved', backgroundColor: '#10B981' },
//             product: 'CPU M7800',
//             customer: 'GlobalTech',
//             createdAt: 'Jan 20, 2025',
//             updatedAt: 'Jan 20, 2025',
//             relationshipType: 'SIMILARITY',
//             contextText: 'Almost identical error pattern - same peripheral bus initialization error code (0x4A3B), same product (CPU M7800). Solution involved adjusting peripheral clock timing parameters in registers 0x1234 and 0x1235.'
//         },
//         {
//             id: '5',
//             title: 'Peripheral bus synchronization issue on M7800 boot sequence',
//             ticketId: '1134',
//             status: { label: 'Resolved', backgroundColor: '#10B981' },
//             product: 'CPU M7800',
//             customer: 'TechSys Inc.',
//             createdAt: 'Dec 12, 2024',
//             updatedAt: 'Dec 12, 2024',
//             relationshipType: 'SIMILARITY',
//             contextText: 'Different error code (0x3B2A) but similar root cause - peripheral clock synchronization during boot sequence. Solution required adding 50ns delay in boot initialization sequence.'
//         }
//     ],
//     relatedResources: [
//         {
//             id: '6',
//             title: 'CPU M7800 Peripheral Bus Timing Configuration',
//             ticketId: '2347',
//             status: { label: 'Article', backgroundColor: '#6B7280' },
//             product: 'Article',
//             customer: 'Quantum Devices',
//             createdAt: 'Apr 28, 2025',
//             updatedAt: 'Apr 28, 2025',
//             relationshipType: 'RELEVANCE',
//             contextText: 'Contains detailed timing diagrams for peripheral bus initialization sequences and troubleshooting steps for error code 0x4A3B specifically. Section 7.1.4 covers clock domain crossing considerations for peripherals.'
//         }
//     ]
// };

// export function SolutionInsights({ data = MOCK_DATA }: SolutionInsightsProps) {
//     const renderSection = (title: string, items: SolutionInsight[]) => {
//         if (!items || items.length === 0) return null;

//         return (
//             <Space direction="vertical" size="none" fullWidth>
//                 <div className="px-6 py-6 bg-neutral-50 border-b border-t first:border-t-0 border-border">
//                     <Text weight="bold" size="lg">{title}</Text>
//                 </div>
//                 <div className="px-6 py-8">
//                     <Space direction="vertical" size="xl" fullWidth>
//                         {items.map((item) => (
//                             <Card key={item.id}>
//                                 <CardHeader withBorder>
//                                     <Space direction="vertical" size="sm" fullWidth>
//                                         <Flex align="center" justify="between" fullWidth wrap="wrap">
//                                             <Flex align="center" gap="sm">
//                                                 <Text weight="bold" size="lg">{item.title}</Text>
//                                                 <Badge style={{ backgroundColor: item.status.backgroundColor, color: 'white', borderColor: 'transparent' }}>
//                                                     {item.status.label}
//                                                 </Badge>
//                                             </Flex>
//                                             <Flex gap="sm">
//                                                 <Button variant="ghost" size="sm" uppercase>View Ticket</Button>
//                                                 <Button variant="outline" size="sm" uppercase>Unlink</Button>
//                                             </Flex>
//                                         </Flex>
//                                         <Flex gap="lg" wrap="wrap">
//                                             <Flex gap="xs" align="center">
//                                                 <Text size="xs" color="neutral-500" weight="bold">ID:</Text>
//                                                 <Text size="xs" color="neutral-400">{item.ticketId}</Text>
//                                             </Flex>
//                                             <Flex gap="xs" align="center">
//                                                 <Text size="xs" color="neutral-500" weight="bold">PRODUCT:</Text>
//                                                 <Text size="xs" color="neutral-400">{item.product}</Text>
//                                             </Flex>
//                                             <Flex gap="xs" align="center">
//                                                 <Text size="xs" color="neutral-500" weight="bold">ORGANIZATION:</Text>
//                                                 <Text size="xs" color="neutral-400">{item.organization}</Text>
//                                             </Flex>
//                                             <Flex gap="xs" align="center">
//                                                 <Text size="xs" color="neutral-500" weight="bold">CREATED:</Text>
//                                                 <Text size="xs" color="neutral-400">{item.createdAt}</Text>
//                                             </Flex>
//                                         </Flex>
//                                     </Space>
//                                 </CardHeader>
//                                 <CardContent>
//                                     <Space direction="vertical" size="xs">
//                                         <Text size="xs" weight="bold" color="primary" uppercase className="tracking-widest">
//                                             {item.relationshipType}
//                                         </Text>
//                                         <Text size="sm" color="neutral-500" leading="relaxed">
//                                             {item.contextText}
//                                         </Text>
//                                     </Space>
//                                 </CardContent>
//                             </Card>
//                         ))}
//                     </Space>
//                 </div>
//             </Space>
//         );
//     };

//     return (
//         <Space direction="vertical" size="none" fullWidth>
//             {renderSection('Related tickets', data.relatedTickets)}
//             {renderSection('Dependencies', data.dependencies)}
//             {renderSection('Similar tickets', data.similarTickets)}
//             {renderSection('Related Resources', data.relatedResources)}
//         </Space>
//     );
// }
