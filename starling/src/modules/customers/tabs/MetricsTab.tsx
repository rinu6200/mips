
// "use client";

// import React from "react";
// import { Card } from "@/components/ui";
// import { Info, CheckCircle2, Star, ChevronDown } from "lucide-react";

// export function MetricsTab() {
//     return (
//         <div className="flex flex-col lg:flex-row gap-6 mt-4 pb-12">
//             {/* Column 1: Relationship Health Score (Left Sidebar) - Fixed 25% or w-1/4 */}
//             <div className="w-full lg:w-1/4 shrink-0">
//                 <Card className="h-full space-y-8 bg-card border border-border">
//                     <div className="flex items-center justify-between">
//                         <h3 className="text-lg font-bold text-neutral-900">Relationship Health Score</h3>
//                         <Info className="w-4 h-4 text-neutral-400 cursor-help" />
//                     </div>

//                     <div className="flex flex-col items-center py-4">
//                         <div className="relative w-40 h-40">
//                             <svg className="w-full h-full transform -rotate-90">
//                                 <circle
//                                     cx="80"
//                                     cy="80"
//                                     r="70"
//                                     strokeWidth="12"
//                                     stroke="currentColor"
//                                     fill="transparent"
//                                     className="text-neutral-100"
//                                 />
//                                 <circle
//                                     cx="80"
//                                     cy="80"
//                                     r="70"
//                                     strokeWidth="12"
//                                     strokeDasharray={440}
//                                     strokeDashoffset={440 - (440 * 82) / 100}
//                                     strokeLinecap="round"
//                                     stroke="currentColor"
//                                     fill="transparent"
//                                     className="text-brand-primary"
//                                 />
//                             </svg>
//                             <div className="absolute inset-0 flex items-center justify-center">
//                                 <span className="text-4xl font-bold text-neutral-900">82%</span>
//                             </div>
//                         </div>
//                     </div>

//                     <HealthSection title="Support Metrics">
//                         <HealthItem checked text="Declining ticket volume" />
//                         <HealthItem checked text="High CSAT score (e.g. 4.5/5 or higher)" />
//                         <HealthItem checked text="Fast average resolution time (< 3 days)" />
//                         <HealthItem checked text="No overdue responses" />
//                     </HealthSection>

//                     <HealthSection title="Account Health & Licensing">
//                         <HealthItem checked text="All licenses active and in use" />
//                         <HealthItem checked text="No payment or billing escalations" />
//                     </HealthSection>

//                     <HealthSection title="Product Usage & Engagement">
//                         <HealthItem checked text="Frequent logins by multiple users" />
//                         <HealthItem checked text="Active use of key products or features" />
//                         <HealthItem checked text="Recent adoption of new features" />
//                     </HealthSection>

//                     <HealthSection title="Bonus Signals">
//                         <div className="flex items-start gap-2.5 text-sm font-medium text-neutral-600">
//                             <Star className="w-4 h-4 text-yellow-500 fill-yellow-500 mt-0.5 shrink-0" />
//                             <span>Advocacy (customer gave a testimonial)</span>
//                         </div>
//                     </HealthSection>
//                 </Card>
//             </div>

//             {/* Main Content Area: 75% of parent */}
//             <div className="flex-1 space-y-6">
//                 {/* Row 1: What's Changed & Engagement Score (60:40) */}
//                 <div className="flex flex-col lg:flex-row gap-6">
//                     <Card className="lg:w-[60%] !p-0 overflow-hidden shadow-sm">
//                         <div className="p-6 border-b border-border flex items-center justify-between">
//                             <h3 className="text-lg font-bold text-neutral-900">What&apos;s Changed?</h3>
//                         </div>
//                         <div className="overflow-x-auto">
//                             <table className="w-full text-left">
//                                 <thead className="bg-[#fbfafe] border-b border-border">
//                                     <tr>
//                                         <th className="p-4 text-[11px] font-bold text-neutral-900 uppercase tracking-widest flex items-center gap-2 cursor-pointer">
//                                             Content <ChevronDown className="w-3.5 h-3.5" />
//                                         </th>
//                                         <th className="p-4 text-[11px] font-bold text-neutral-900 uppercase tracking-widest">
//                                             <div className="flex items-center gap-2 cursor-pointer">
//                                                 Signal <ChevronDown className="w-3.5 h-3.5" />
//                                             </div>
//                                         </th>
//                                     </tr>
//                                 </thead>
//                                 <tbody className="divide-y divide-gray-50">
//                                     <SignalRow label="Product usage" signal="Downloads up 45% this month vs. last 📈" />
//                                     <SignalRow label="Engagement" signal="Portal logins increased from 24 to 27 week-over-week 🔼" />
//                                     <SignalRow label="Support" signal="3 new tickets opened this week 🟠" />
//                                     <SignalRow label="Activity" signal={<span>1 new user joined in last 14 days 🟢 <span className="text-neutral-400 font-normal">(onboarding in progress)</span></span>} />
//                                     <SignalRow label="Feature adoption" signal="First use of FPGA Power Debugger tool this month ✨" borderNone />
//                                 </tbody>
//                             </table>
//                         </div>
//                     </Card>

//                     <Card className="lg:w-[40%] shadow-sm">
//                         <div className="flex justify-between items-start mb-6">
//                             <div>
//                                 <h3 className="text-lg font-bold text-neutral-900">Engagement score</h3>
//                                 <p className="text-xs text-neutral-400 font-medium">(April 2025)</p>
//                             </div>
//                         </div>
//                         <div className="space-y-6">
//                             <ScoreItem value="37" label="Portal visits" />
//                             <ScoreItem value="11.8" label="Av. portal time" unit="min" />
//                             <ScoreItem value="+1.3" label="Portal usage" unit="%" color="text-emerald-600" />
//                         </div>
//                     </Card>
//                 </div>

//                 {/* Row 2: Ticket Volume Trend & Tickets (60:40) */}
//                 <div className="flex flex-col lg:flex-row gap-6">
//                     <Card className="lg:w-[60%] shadow-sm overflow-hidden">
//                         <div className="flex justify-between items-start mb-6">
//                             <div>
//                                 <h3 className="text-lg font-bold text-neutral-900">Ticket volume trend</h3>
//                                 <p className="text-xs text-neutral-400 font-medium">(last 6 months)</p>
//                             </div>
//                         </div>
//                         <div className="h-44 w-full flex items-end justify-between px-2 pt-8 relative overflow-hidden">
//                             <div className="absolute left-0 h-full border-l border-border flex flex-col justify-between text-[10px] text-neutral-400 pr-2 z-10">
//                                 <span>15</span><span>10</span><span>5</span><span>0</span>
//                             </div>
//                             <svg viewBox="0 0 600 150" className="w-full h-full text-brand-primary ml-6" preserveAspectRatio="none">
//                                 <path
//                                     d="M 0 100 L 100 140 L 200 120 L 300 20 L 400 120 L 500 130 L 600 100"
//                                     fill="none"
//                                     stroke="#e5e7eb"
//                                     strokeWidth="2"
//                                 />
//                                 <path
//                                     d="M 0 100 L 100 140 L 200 120 L 300 20 L 400 120 L 500 130 L 600 100"
//                                     fill="none"
//                                     stroke="currentColor"
//                                     strokeWidth="2.5"
//                                 />
//                                 {[0, 100, 200, 300, 400, 500, 600].map((x, i) => (
//                                     <circle key={i} cx={x} cy={[100, 140, 120, 20, 120, 130, 100][i]} r="4" fill="currentColor" />
//                                 ))}
//                                 <line x1="400" y1="0" x2="400" y2="150" stroke="#db2777" strokeDasharray="4" strokeWidth="1.5" />
//                             </svg>
//                             <div className="absolute bottom-[-24px] left-8 right-2 flex justify-between text-[10px] text-neutral-600 font-bold">
//                                 <span>Dec 24</span><span>Jan 25</span><span>Feb 25</span><span>Mar 25</span><span>Apr 25</span><span>May 25</span>
//                             </div>
//                         </div>
//                     </Card>

//                     <Card className="lg:w-[40%] shadow-sm relative overflow-hidden">
//                         <div className="flex justify-between items-start mb-6">
//                             <div>
//                                 <h3 className="text-lg font-bold text-neutral-900">Tickets</h3>
//                                 <p className="text-xs text-neutral-400 font-medium">(as of May, 01 2025)</p>
//                             </div>
//                             <button className="text-brand-primary text-[11px] font-bold hover:underline">View all tickets</button>
//                         </div>
//                         <div className="grid grid-cols-3 gap-2 mb-6">
//                             <TicketCount value="2" label="Urgent tickets" />
//                             <TicketCount value="2" label="Open tickets" />
//                             <TicketCount value="16" label="Resolved tickets" />
//                         </div>
//                         <div className="space-y-3 pt-4 border-t border-border">
//                             <p className="text-[11px] font-bold text-neutral-500">
//                                 Latest ticket: <span className="text-neutral-900 font-medium">Clock sync issue with M6500 peri.. (Apr 27, 2025)</span>
//                             </p>
//                             <p className="text-[11px] font-bold text-neutral-500">
//                                 Latest response: <span className="text-neutral-900 font-medium">Config solution - Kurt Martin (Apr 29, 2025)</span>
//                             </p>
//                         </div>
//                     </Card>
//                 </div>

//                 {/* Row 3: Most Downloaded & Average Monthly (60:40) */}
//                 <div className="flex flex-col lg:flex-row gap-6">
//                     <Card className="lg:w-[60%] shadow-sm overflow-hidden">
//                         <div className="flex justify-between items-start mb-6">
//                             <div>
//                                 <h3 className="text-lg font-bold text-neutral-900">Most downloaded products</h3>
//                                 <p className="text-xs text-neutral-400 font-bold">(year to date)</p>
//                             </div>
//                             <button className="text-brand-primary text-[11px] font-bold hover:underline">View all</button>
//                         </div>
//                         <div className="space-y-3">
//                             <BarItem label="RISCV MTI toolchain v.1.15" value={37} max={40} />
//                             <BarItem label="RISCV MTI toolchain v.1.14" value={33} max={40} />
//                             <BarItem label="RISCV MTI toolchain v.1.13" value={29} max={40} />
//                         </div>
//                         <div className="mt-4 pt-4 border-t border-border">
//                             <p className="text-[11px] text-neutral-500 font-bold">
//                                 Most downloaded product (all time): <span className="text-neutral-900">Codescape GNU Tools Package (27 downloads)</span>
//                             </p>
//                         </div>
//                     </Card>

//                     <Card className="lg:w-[40%] shadow-sm flex flex-col h-[320px]">
//                         <div className="flex flex-col mb-4">
//                             <h3 className="text-lg font-bold text-neutral-900">Average monthly downloads</h3>
//                             <p className="text-xs text-neutral-400 font-medium">(last 6 months)</p>
//                         </div>
//                         <div className="flex-1 flex items-end justify-between gap-1.5 px-2 pb-8">
//                             <SimpleBar value={3} month="Nov" color="bg-[#581c87]" />
//                             <SimpleBar value={10} month="Dec" color="bg-[#be185d]" />
//                             <SimpleBar value={8} month="Jan" color="bg-[#be185d]" />
//                             <SimpleBar value={6} month="Feb" color="bg-[#be185d]" />
//                             <SimpleBar value={8} month="Mar" color="bg-[#f472b6]" />
//                             <SimpleBar value={5} month="Apr" color="bg-[#f472b6]" />
//                             <SimpleBar value={3} month="May" color="bg-[#f472b6]" />
//                         </div>
//                     </Card>
//                 </div>
//             </div>
//         </div>
//     );
// }

// function HealthSection({ title, children }: { title: string, children: React.ReactNode }) {
//     return (
//         <div className="space-y-4">
//             <h4 className="text-[11px] font-bold text-neutral-400 uppercase tracking-widest">{title}</h4>
//             <div className="space-y-2.5">
//                 {children}
//             </div>
//         </div>
//     );
// }

// function HealthItem({ checked, text }: { checked: boolean, text: string }) {
//     return (
//         <div className="flex items-start gap-2.5 text-sm font-medium text-neutral-600">
//             <CheckCircle2 className={`w-4 h-4 ${checked ? 'text-emerald-500 fill-emerald-50' : 'text-neutral-200'} mt-0.5 shrink-0`} />
//             <span>{text}</span>
//         </div>
//     );
// }

// function SignalRow({ label, signal, borderNone }: { label: string, signal: React.ReactNode, borderNone?: boolean }) {
//     return (
//         <tr className={`group hover:bg-background transition-all ${borderNone ? '' : 'border-b border-border'}`}>
//             <td className="p-4 text-sm font-bold text-neutral-900 whitespace-nowrap">{label}</td>
//             <td className="p-4 text-sm text-neutral-900 font-bold">{signal}</td>
//         </tr>
//     );
// }

// function BarItem({ label, value, max }: { label: string, value: number, max: number }) {
//     return (
//         <div className="w-full relative group h-10 overflow-hidden rounded-md bg-muted">
//             <div
//                 className="absolute inset-y-0 left-0 bg-[#be185d] transition-all duration-700 ease-out group-hover:brightness-110"
//                 style={{ width: `${(value / max) * 100}%` }}
//             ></div>
//             <div className="absolute inset-0 flex justify-between items-center px-4 text-[11px] font-bold pointer-events-none z-10">
//                 <span className="truncate max-w-[80%] text-white">{label}</span>
//                 <span>{value}</span>
//             </div>
//         </div>
//     );
// }

// function ScoreItem({ value, label, unit, color = "text-neutral-900" }: { value: string, label: string, unit?: string, color?: string }) {
//     return (
//         <div className="text-center pb-6 border-b border-border last:border-0 last:pb-0">
//             <div className="flex items-baseline justify-center gap-0.5">
//                 <span className={`text-4xl font-bold ${color}`}>{value}</span>
//                 {unit && <span className="text-sm font-bold text-neutral-500">{unit}</span>}
//             </div>
//             <div className="text-xs font-bold text-neutral-400 mt-1">{label}</div>
//         </div>
//     );
// }

// function TicketCount({ value, label }: { value: string, label: string }) {
//     return (
//         <div className="text-center">
//             <div className="text-3xl font-bold text-neutral-900">{value}</div>
//             <div className="text-[10px] font-bold text-neutral-400 leading-tight mt-1">{label}</div>
//         </div>
//     );
// }

// function SimpleBar({ value, month, color }: { value: number, month: string, color: string }) {
//     return (
//         <div className="flex-1 flex flex-col items-center gap-2 group">
//             <div className="relative w-full h-[120px] flex flex-col items-center justify-end">
//                 <div
//                     className={`w-full max-w-[32px] rounded-sm shadow-sm transition-all duration-500 group-hover:scale-x-110 ${color}`}
//                     style={{ height: `${value * 12}px` }}
//                 ></div>
//                 <span className="absolute -top-6 text-[10px] font-bold text-neutral-900 bg-card px-1.5 py-0.5 rounded shadow-sm opacity-100">{value}</span>
//             </div>
//             <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">{month}</span>
//         </div>
//     );
// }
