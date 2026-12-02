
// "use client";

// import React from "react";
// import { Card, CardHeader, CardTitle } from "@/components/ui";
// import { CheckCircle, MoreVertical, User, Layout, Ticket, Users, Calendar, ChevronRight, Download, Clock, ChevronDown } from "lucide-react";
// import { Customer, MOCK_CUSTOMER_SUMMARY, MOCK_ACTIVITIES, MOCK_ALERTS, MOCK_INSIGHTS } from "../mockData";

// export function OverviewTab({ customer }: { customer: Customer }) {
//   return (
//     <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
//       {/* Left Column */}
//       <div className="flex flex-col gap-6">
//         <Card>
//           <div className="flex items-center justify-between mb-6">
//             <h3 className="text-lg font-bold text-neutral-900">Customer Details</h3>
//           </div>
//           <div className="space-y-6">
//             <div>
//               <span className="text-sm font-medium text-neutral-400 block mb-2">About</span>
//               <p className="text-sm font-bold text-neutral-900 leading-relaxed">{customer.about}</p>
//             </div>
//             {[
//               { label: "Support Type", value: customer.supportType, badge: "premium" },
//               { label: "Industry", value: customer.industry, badge: "education" },
//               { label: "Customer Since", value: customer.customerSince },
//               { label: "Primary Contact", value: customer.primaryContact },
//               { label: "Location", value: customer.location },
//               { label: "Allowed IPs", value: customer.allowedIPs },
//             ].map((field, i) => (
//               <div key={i} className="flex justify-between items-start gap-4">
//                 <span className="text-sm font-medium text-neutral-400">{field.label}</span>
//                 {field.badge ? (
//                   <span className={`px-3 py-0.5 rounded-full text-xs font-bold ${field.badge === 'premium' ? 'bg-emerald-50 text-emerald-700' : 'bg-neutral-100 text-neutral-600'
//                     }`}>
//                     {field.value}
//                   </span>
//                 ) : (
//                   <span className="text-sm font-bold text-neutral-900 text-right">{field.value}</span>
//                 )}
//               </div>
//             ))}
//           </div>
//         </Card>

//         <Card>
//           <h3 className="text-lg font-bold text-neutral-900 mb-6">Current Account Summary</h3>
//           <div className="space-y-1">
//             <SummaryItem icon={Layout} label="Products Licensed" value={MOCK_CUSTOMER_SUMMARY.productsLicensed} />
//             <SummaryItem icon={Layout} label="Active Projects" value={MOCK_CUSTOMER_SUMMARY.activeProjects} />
//             <SummaryItem icon={Ticket} label="Active Tickets" value={MOCK_CUSTOMER_SUMMARY.activeTickets} />
//             <SummaryItem icon={Users} label="Active Users" value={MOCK_CUSTOMER_SUMMARY.activeUsers} />
//             <SummaryItem icon={Calendar} label="Renewals Upcoming" value={MOCK_CUSTOMER_SUMMARY.renewalsUpcoming} />
//           </div>
//         </Card>
//       </div>

//       {/* Middle Column */}
//       <div className="flex flex-col gap-6">
//         <Card>
//           <div className="flex items-center gap-2 mb-6">
//             <h3 className="text-lg font-bold text-neutral-900">Relationship Health Score</h3>
//           </div>
//           <div className="flex items-center gap-8 mb-6">
//             <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
//               <svg className="w-full h-full transform -rotate-90">
//                 <circle cx="56" cy="56" r="50" fill="transparent" stroke="#FCE4EC" strokeWidth="12" />
//                 <circle cx="56" cy="56" r="50" fill="transparent" stroke="#E91E63" strokeWidth="12" strokeDasharray="314.159" strokeDashoffset={314.159 * (1 - 0.82)} strokeLinecap="round" />
//               </svg>
//               <span className="absolute text-2xl font-bold text-neutral-900">82%</span>
//             </div>
//             <div className="flex flex-col gap-2">
//               <div className="text-sm font-bold text-neutral-900">Key Metrics</div>
//               {[
//                 "Declining ticket volume",
//                 "High CSAT score (e.g. 4.5/5+)",
//                 "All licenses active and in use",
//                 "Multiple logins by unique users"
//               ].map((metric, i) => (
//                 <div key={i} className="flex items-center gap-2">
//                   <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
//                   <span className="text-sm font-medium text-neutral-600">{metric}</span>
//                 </div>
//               ))}
//               <p className="text-xs text-neutral-400 mt-2">Improve this relationship by scheduling ad-hoc checkins.</p>
//             </div>
//           </div>
//         </Card>

//         <Card>
//           <h3 className="text-lg font-bold text-neutral-900 mb-6">Customer Activity</h3>
//           <div className="space-y-4">
//             {MOCK_ACTIVITIES.map((activity) => (
//               <div key={activity.id} className="flex gap-3 p-3 border border-border rounded-xl hover:bg-muted transition-colors">
//                 <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 ${activity.avatar === 'MJ' ? 'bg-emerald-600' : activity.avatar === 'EC' ? 'bg-blue-600' : 'bg-pink-600'
//                   }`}>
//                   {activity.avatar}
//                 </div>
//                 <div className="flex-1 min-w-0">
//                   <div className="flex items-baseline justify-between gap-2">
//                     <span className="text-sm font-bold text-neutral-900">{activity.user}</span>
//                     <span className="text-xs text-neutral-400 shrink-0">{activity.timestamp}</span>
//                   </div>
//                   <p className="text-sm text-neutral-500 mt-0.5 truncate">
//                     <span className="font-bold">{activity.activity.split(' ')[0]}</span> {activity.activity.split(' ').slice(1).join(' ')}
//                   </p>
//                 </div>
//               </div>
//             ))}
//           </div>
//         </Card>
//       </div>

//       {/* Right Column */}
//       <div className="flex flex-col gap-6">
//         <div className="bg-[#FFFDE7] rounded-2xl border border-yellow-100 p-6 flex flex-col gap-6">
//           <h3 className="text-lg font-bold text-neutral-900">Needs Attention</h3>
//           <div className="space-y-3">
//             {MOCK_ALERTS.map((alert) => (
//               <button key={alert.id} className="flex items-center gap-3 w-full text-left group p-3 border border-yellow-200/50 rounded-xl hover:bg-yellow-50/50 transition-colors">
//                 <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${alert.type === 'user' ? 'bg-yellow-100' : alert.type === 'project' ? 'bg-orange-100' : 'bg-yellow-100'
//                   }`}>
//                   {alert.type === 'user' ? <User className="w-5 h-5 text-yellow-700" /> :
//                     alert.type === 'project' ? <Layout className="w-5 h-5 text-orange-700" /> :
//                       <div className="w-5 h-5 text-yellow-700 border-2 border-yellow-700 rounded-full flex items-center justify-center text-xs font-bold">!</div>}
//                 </div>
//                 <div className="flex-1 min-w-0">
//                   <div className="text-sm font-bold text-neutral-900 truncate">{alert.title}</div>
//                   <div className="text-xs text-neutral-500 truncate">{alert.description}</div>
//                 </div>
//                 <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:translate-x-1 transition-transform shrink-0" />
//               </button>
//             ))}
//           </div>
//         </div>

//         <Card>
//           <div className="flex items-center justify-between mb-6">
//             <h3 className="text-lg font-bold text-neutral-900">Monthly Customer Insights</h3>
//             <span className="text-xs text-neutral-400 font-medium whitespace-nowrap">{MOCK_INSIGHTS.month}</span>
//           </div>
//           <div className="space-y-6">
//             {[
//               { label: "Information obtained", value: `${MOCK_INSIGHTS.downloads} downloads`, icon: Download },
//               { label: "Engagement", value: `${MOCK_INSIGHTS.uniqueUsers} unique users`, icon: Users },
//               { label: "Total platform time", value: MOCK_INSIGHTS.totalPlatformTime, icon: Clock },
//             ].map((item, i) => (
//               <div key={i} className="flex items-center justify-between">
//                 <span className="text-sm font-medium text-neutral-400">{item.label}</span>
//                 <span className="text-sm font-bold text-neutral-900">{item.value}</span>
//               </div>
//             ))}
//           </div>
//         </Card>
//       </div>
//     </div>
//   );
// }

// function SummaryItem({ icon: Icon, label, value }: { icon: any, label: string, value: number }) {
//   return (
//     <button className="flex items-center justify-between w-full py-4 group hover:bg-muted/50 px-2 rounded-xl transition-colors">
//       <div className="flex items-center gap-3">
//         <div className="w-8 h-8 rounded-lg bg-brand-primary/10 flex items-center justify-center shrink-0">
//           <Icon className="w-4 h-4 text-brand-primary" />
//         </div>
//         <span className="text-sm font-bold text-neutral-900">{value} {label}</span>
//       </div>
//       <ChevronRight className="w-4 h-4 text-neutral-300 group-hover:translate-x-1 transition-transform" />
//     </button>
//   );
// }
