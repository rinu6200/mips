// "use client";

// import React from 'react';
// import { CustomerContextData } from './types';
// import { ClipboardList, Building2 } from 'lucide-react';
// import { Card, CardContent, CardHeader, CardTitle, Flex, Space, Text, Badge, Avatar, Grid, Button } from "../ui";

// interface CustomerContextProps {
//     data?: CustomerContextData;
// }

// const MOCK_DATA: CustomerContextData = {
//     projectDescription: "Integration of M7800 CPU into next-generation consumer IoT devices with enhanced security features and low power consumption.",
//     keyDetails: [
//         { label: "Phase", value: "Integration Testing" },
//         { label: "Start Date", value: "Jan 15, 2025" },
//         { label: "Target Completion", value: "Aug 30, 2025" }
//     ],
//     metrics: [
//         { label: "Schedule", value: "On track", color: "primary" },
//         { label: "Support tickets", value: "Elevated volume", color: "primary" },
//         { label: "Engagement", value: "Strong activity", color: "primary" },
//         { label: "Deliverables", value: "100% delivered", color: "primary" }
//     ],
//     mipsTeam: [
//         { name: "Sarah Williams", role: "Account Manager", initials: "SC", backgroundColor: "#5B21B6" },
//         { name: "Robert Chen", role: "Technical Lead", initials: "RC", backgroundColor: "#92400E" },
//         { name: "Matt Johnson", role: "Support Engineer", initials: "MJ", backgroundColor: "#065F46" }
//     ],
//     customerInfo: {
//         name: "Acme Electronics",
//         logoUrl: "https://placehold.net/9.png",
//         supportLevel: "Premium Support"
//     },
//     primaryContacts: [
//         { name: "John Davis", role: "Hardware Integration Lead", initials: "JD", backgroundColor: "#1E3A8A" },
//         { name: "Amy Thompson", role: "Technical Director", initials: "AT", backgroundColor: "#831843" }
//     ],
//     technicalCards: [
//         {
//             title: "Product Details",
//             details: [
//                 { label: "Current Version", value: "v4.2.0-stable" },
//                 { label: "Delivery Date", value: "Feb 10, 2025" },
//                 { label: "License", value: "Enterprise Unlimited" },
//                 { label: "Support Level", value: "Premium" }
//             ]
//         },
//         {
//             title: "Integration Details",
//             details: [
//                 { label: "Platform", value: "Custom ASIC with Acme SoCs" },
//                 { label: "OS", value: "Embedded Linux 5.4" },
//                 { label: "Peripherals", value: "UART, SPI, I2C, GPIO" },
//                 { label: "Security Features", value: "Enabled" }
//             ]
//         },
//         {
//             title: "Configuration",
//             details: [
//                 { label: "Cache", value: "128KB L1, 1MB L2" },
//                 { label: "Clock", value: "1.2GHz (custom)" },
//                 { label: "Peripherals", value: "UART, SPI, I2C, GPIO" },
//                 { label: "Security Features", value: "Enabled" }
//             ]
//         }
//     ]
// };

// export function CustomerContext({ data = MOCK_DATA }: CustomerContextProps) {
//     return (
//         <Grid template={{ base: "1fr", lg: "2fr 1fr" }} gap="lg">
//             {/* Left Column Content Area */}
//             <Space direction="vertical" size="lg" fullWidth>
//                 {/* Project Overview Card */}
//                 <Card>
//                     <CardHeader withBorder variant="flat">
//                         <CardTitle level={3}>Project Overview</CardTitle>
//                         <Button variant="ghost" size="sm" uppercase>View Project Details</Button>
//                     </CardHeader>

//                     <CardContent noPadding>
//                         <Space direction="vertical" size="none" fullWidth>
//                             {/* Project Header Info */}
//                             <div className="p-6 border-b border-border">
//                                 <Flex align="start" gap="lg">
//                                     <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center border border-border shrink-0">
//                                         <ClipboardList className="w-8 h-8 text-neutral-900" />
//                                     </div>
//                                     <Space direction="vertical" size="xs">
//                                         <Text weight="bold" size="lg">ACME-CPU-23</Text>
//                                         <Text color="neutral-400" leading="relaxed">
//                                             {data.projectDescription}
//                                         </Text>
//                                     </Space>
//                                 </Flex>
//                             </div>

//                             {/* Key Details & MIPS Team */}
//                             <Grid template={{ base: "1fr", sm: "1fr 1fr" }} gap="xxl" className="p-6 border-b border-border">
//                                 {/* Key Details */}
//                                 <Space direction="vertical" size="lg">
//                                     <Text weight="bold">Key Details</Text>
//                                     <Space direction="vertical" size="md">
//                                         {data.keyDetails.map((detail, i) => (
//                                             <div key={i}>
//                                                 <Text size="sm" color="neutral-400" display="block">{detail.label}</Text>
//                                                 <Text size="sm" weight="medium">{detail.value}</Text>
//                                             </div>
//                                         ))}
//                                     </Space>
//                                 </Space>

//                                 {/* MIPS Team */}
//                                 <Space direction="vertical" size="lg">
//                                     <Text weight="bold">MIPS Team</Text>
//                                     <Space direction="vertical" size="md">
//                                         {data.mipsTeam.map((member, i) => (
//                                             <Flex key={i} align="center" gap="sm">
//                                                 <Avatar
//                                                     size="sm"
//                                                     initials={member.initials}
//                                                     name={member.name}
//                                                     backgroundColor={member.backgroundColor}
//                                                 />
//                                                 <div>
//                                                     <Text size="sm" weight="medium" display="block">{member.name}</Text>
//                                                     <Text size="xs" color="neutral-400">{member.role}</Text>
//                                                 </div>
//                                             </Flex>
//                                         ))}
//                                     </Space>
//                                 </Space>
//                             </Grid>

//                             {/* Project Health */}
//                             <div className="p-6">
//                                 <Text weight="bold" display="block" className="mb-6">Project Health</Text>
//                                 <Flex wrap="wrap" align="center" justify="between" className="gap-y-6">
//                                     {data.metrics.map((metric, i) => (
//                                         <Flex key={i} direction="column" gap="xs" align="center" className="flex-1 min-w-[120px] last:border-0 border-r border-border">
//                                             <Text weight="bold" color={metric.color as any}>
//                                                 {metric.value}
//                                             </Text>
//                                             <Text size="sm" color="neutral-400">{metric.label}</Text>
//                                         </Flex>
//                                     ))}
//                                 </Flex>
//                             </div>
//                         </Space>
//                     </CardContent>
//                 </Card>

//                 {/* Customer Overview Card */}
//                 <Card>
//                     <CardHeader withBorder variant="flat">
//                         <CardTitle level={3}>Customer Overview</CardTitle>
//                         <Button variant="ghost" size="sm" uppercase>View Customer Profile</Button>
//                     </CardHeader>

//                     <CardContent noPadding>
//                         <Space direction="vertical" size="none" fullWidth>
//                             {/* Company Info Header */}
//                             <div className="p-6 border-b border-border">
//                                 <Flex align="start" gap="lg">
//                                     <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center border border-border shrink-0">
//                                         <Building2 className="w-8 h-8 text-neutral-900" />
//                                     </div>
//                                     <Space direction="vertical" size="xs">
//                                         <Text weight="bold" size="lg">{data.customerInfo.name}</Text>
//                                         <Flex align="center" gap="sm" wrap="wrap">
//                                             <Text size="sm" color="neutral-300">{data.customerInfo.supportLevel}</Text>
//                                             <Text size="sm" color="neutral-300">·</Text>
//                                             <Text size="sm" color="neutral-300">Customer since 2020</Text>
//                                             <Text size="sm" color="neutral-300">·</Text>
//                                             <Text size="sm" color="neutral-300">Consumer Electronics</Text>
//                                         </Flex>
//                                     </Space>
//                                 </Flex>
//                             </div>

//                             {/* Primary Contacts */}
//                             <div className="p-6 border-b border-border">
//                                 <Space direction="vertical" size="lg">
//                                     <Text weight="bold">Primary Contacts</Text>
//                                     <Flex wrap="wrap" gap="xl">
//                                         {data.primaryContacts.map((contact, i) => (
//                                             <Flex key={i} align="center" gap="sm">
//                                                 <Avatar
//                                                     size="sm"
//                                                     initials={contact.initials}
//                                                     name={contact.name}
//                                                     backgroundColor={contact.backgroundColor}
//                                                 />
//                                                 <div>
//                                                     <Text size="sm" weight="medium" display="block">{contact.name}</Text>
//                                                     <Text size="xs" color="neutral-400">{contact.role}</Text>
//                                                 </div>
//                                             </Flex>
//                                         ))}
//                                     </Flex>
//                                 </Space>
//                             </div>

//                             {/* Support History */}
//                             <div className="p-6">
//                                 <Text weight="bold" display="block" className="mb-6">Support History</Text>
//                                 <Flex wrap="wrap" align="center" justify="between" className="gap-y-6">
//                                     <Flex direction="column" gap="xs" align="center" className="flex-1 min-w-[120px] border-r border-border">
//                                         <Text weight="bold" color="primary">On track</Text>
//                                         <Text size="sm" color="neutral-400">Open Tickets</Text>
//                                     </Flex>
//                                     <Flex direction="column" gap="xs" align="center" className="flex-1 min-w-[120px] border-r border-border">
//                                         <Text weight="bold" color="primary">Elevated volume</Text>
//                                         <Text size="sm" color="neutral-400">Resolved</Text>
//                                     </Flex>
//                                     <Flex direction="column" gap="xs" align="center" className="flex-1 min-w-[120px]">
//                                         <Text weight="bold" color="primary">Strong activity</Text>
//                                         <Text size="sm" color="neutral-400">Avg Resolution</Text>
//                                     </Flex>
//                                 </Flex>
//                             </div>
//                         </Space>
//                     </CardContent>
//                 </Card>
//             </Space>

//             {/* Right Column Content Area (Technical Details) */}
//             <Space direction="vertical" size="lg" fullWidth>
//                 {data.technicalCards?.map((card, i) => (
//                     <Card key={i}>
//                         <CardHeader withBorder>
//                             <CardTitle level={4}>{card.title}</CardTitle>
//                         </CardHeader>
//                         <CardContent spacing="compact">
//                             <Grid template={{ base: "1fr 1fr", lg: "1fr" }} gap="lg">
//                                 {card.details.map((detail, j) => (
//                                     <div key={j}>
//                                         <Text size="sm" color="neutral-400" weight="medium" display="block">{detail.label}</Text>
//                                         <Text size="sm" weight="medium">{detail.value}</Text>
//                                     </div>
//                                 ))}
//                             </Grid>
//                         </CardContent>
//                     </Card>
//                 ))}
//             </Space>
//         </Grid>
//     );
// }
