"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Modal } from "../ui";

type HostIdMethod = "methodA" | "methodB" | "methodC";

/** Guidance for finding the license-server Host ID, shared by the evaluation request forms. */
export function HostIdHelpModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
    const [activeTab, setActiveTab] = useState<HostIdMethod>("methodA");
    const [copiedCommand, setCopiedCommand] = useState<string | null>(null);

    const handleCopyCommand = (command: string) => {
        navigator.clipboard.writeText(command);
        setCopiedCommand(command);
        setTimeout(() => setCopiedCommand(null), 2000);
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Determining a Valid Host ID of Your License Server"
            maxWidth="max-w-2xl"
        >
            <div className="p-6 space-y-6">
                {/* General Info Card */}
                <div className="bg-neutral-50 dark:bg-neutral-900/50 border border-border rounded-2xl p-4 space-y-2.5 text-sm">
                    <p className="font-semibold text-neutral-700 dark:text-neutral-400">
                        Log in to the computer that you want to use as a license server. This may be a Linux or a Windows computer.
                    </p>
                    <p className="text-xs text-neutral-500 leading-relaxed">
                        <strong>Note:</strong> In most organizations, the license server will be different from the compute server on which you will run your software products, as the software product can check out licenses from the license server via the network. Using your compute server as your license server is supported though.
                    </p>
                </div>

                {/* Method Tabs */}
                <div className="flex border-b border-border  gap-2">
                    {(["methodA", "methodB", "methodC"] as const).map((tab) => (
                        <button
                            key={tab}
                            type="button"
                            className={`flex-1 py-3 text-center text-sm font-semibold border-b-2 transition-all ${activeTab === tab
                                ? "border-brand-primary text-brand-primary font-bold"
                                : "border-transparent text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
                                }`}
                            onClick={() => setActiveTab(tab)}
                        >
                            {tab === "methodA" && "Method A (Physical)"}
                            {tab === "methodB" && "Method B (MIPS Pkg)"}
                            {tab === "methodC" && "Method C (Cloud VM)"}
                        </button>
                    ))}
                </div>

                {/* Content area */}
                <div className="min-h-[300px]">
                    {activeTab === "methodA" && (
                        <div className="space-y-5 animate-in fade-in duration-200">
                            <div>
                                <h4 className="text-base font-bold text-neutral-800 dark:text-neutral-400 mb-1">
                                    Method A - For a physical computer
                                </h4>
                                <p className="text-sm text-neutral-500">
                                    Retrieve the Host ID using standard built-in operating system tools.
                                </p>
                            </div>

                            <div className="space-y-4">
                                {/* Linux */}
                                <div className="space-y-2 border border-border p-4 rounded-xl">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider bg-neutral-20 dark:bg-neutral-100 px-2 py-0.5 rounded">
                                            Linux
                                        </span>
                                    </div>
                                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                                        Run the <code>ifconfig</code> command in a Linux shell:
                                    </p>
                                    <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                        <code className="text-neutral-700 dark:text-neutral-400">/sbin/ifconfig -a | grep -i ether</code>
                                        <button
                                            type="button"
                                            onClick={() => handleCopyCommand("/sbin/ifconfig -a | grep -i ether")}
                                            className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            title="Copy command"
                                        >
                                            {copiedCommand === "/sbin/ifconfig -a | grep -i ether" ? (
                                                <Check className="w-4 h-4 text-green-500" />
                                            ) : (
                                                <Copy className="w-4 h-4" />
                                            )}
                                        </button>
                                    </div>
                                    <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 font-mono text-xs text-neutral-400">
                                        <div className="text-neutral-400 select-none">Example output:</div>
                                        <div>PROMPT&gt; /sbin/ifconfig -a | grep -i ether</div>
                                        <div className="text-neutral-800 dark:text-neutral-400 font-semibold">ether AB:CD:EF:01:23:45  txqueuelen 1000  (Ethernet)</div>
                                    </div>
                                    <p className="text-xs text-neutral-500">
                                        Use the listed ethernet MAC address without colons as your host ID: <strong className="font-mono text-neutral-800 dark:text-neutral-500">ABCDEF012345</strong>.
                                    </p>
                                </div>

                                {/* Windows */}
                                <div className="space-y-2 border border-border p-4 rounded-xl">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider bg-neutral-20 dark:bg-neutral-100 px-2 py-0.5 rounded">
                                            Windows
                                        </span>
                                    </div>
                                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                                        Run the <code>ipconfig</code> command in a Windows Command Prompt:
                                    </p>
                                    <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                        <code className="text-neutral-700 dark:text-neutral-400">ipconfig/all</code>
                                        <button
                                            type="button"
                                            onClick={() => handleCopyCommand("ipconfig/all")}
                                            className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            title="Copy command"
                                        >
                                            {copiedCommand === "ipconfig/all" ? (
                                                <Check className="w-4 h-4 text-green-500" />
                                            ) : (
                                                <Copy className="w-4 h-4" />
                                            )}
                                        </button>
                                    </div>
                                    <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 font-mono text-xs text-neutral-400">
                                        <div className="text-neutral-400 select-none">Example output snippet:</div>
                                        <div>PROMPT&gt; ipconfig/all</div>
                                        <div>...</div>
                                        <div>Ethernet adapter Ethernet xyz</div>
                                        <div className="text-neutral-800 dark:text-neutral-400 font-semibold">   Physical address . . . . . . . . . : AB-CD-EF-01-23-45</div>
                                        <div>...</div>
                                    </div>
                                    <p className="text-xs text-neutral-500">
                                        Look for the adapter of an ethernet chip on the motherboard. Use the listed ethernet MAC address without dashes as your host ID: <strong className="font-mono text-neutral-800 dark:text-neutral-500">ABCDEF012345</strong>.
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === "methodB" && (
                        <div className="space-y-5 animate-in fade-in duration-200">
                            <div>
                                <h4 className="text-base font-bold text-neutral-800 dark:text-neutral-400 mb-1">
                                    Method B - For a physical computer or non-cloud virtual machine
                                </h4>
                                <div className="mt-2 text-xs text-brand-primary bg-brand-primary/5 px-3 py-2 rounded-lg border border-brand-primary/10">
                                    <strong>Requirement:</strong> Requires downloading the MIPS license management package from the MIPS Atlas Portal.
                                </div>
                            </div>

                            <div className="space-y-4">
                                <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                                    In a terminal window (Linux shell or Windows Command Prompt), navigate to the folder containing the MIPS license management package, and run:
                                </p>
                                <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                    <code className="text-neutral-700 dark:text-neutral-400">lmhostid</code>
                                    <button
                                        type="button"
                                        onClick={() => handleCopyCommand("lmhostid")}
                                        className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                        title="Copy command"
                                    >
                                        {copiedCommand === "lmhostid" ? (
                                            <Check className="w-4 h-4 text-green-500" />
                                        ) : (
                                            <Copy className="w-4 h-4" />
                                        )}
                                    </button>
                                </div>
                                <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 font-mono text-xs text-neutral-400">
                                    <div className="text-neutral-400 select-none">Example output:</div>
                                    <div>PROMPT&gt; lmhostid</div>
                                    <div>lmhostid - Copyright (c) 1989-2024 Flexera. All Rights Reserved.</div>
                                    <div className="text-neutral-800 dark:text-neutral-400 font-semibold">The FlexNet host ID of this machine is &quot;abcdef012345 abcdef567890&quot;</div>
                                    <div className="text-neutral-500 italic mt-1">Only use ONE from the list of hostids.</div>
                                </div>
                                <p className="text-xs text-neutral-500">
                                    You can use any of the listed host IDs, such as <strong className="font-mono text-neutral-800 dark:text-neutral-500">abcdef567890</strong> in the example above, provided that it corresponds to a physical device (e.g. the motherboard ethernet chip).
                                </p>
                            </div>
                        </div>
                    )}

                    {activeTab === "methodC" && (
                        <div className="space-y-5 animate-in fade-in duration-200">
                            <div>
                                <h4 className="text-base font-bold text-neutral-800 dark:text-neutral-400 mb-1">
                                    Method C - For a license server that is a cloud virtual machine
                                </h4>
                                <div className="mt-2 text-xs text-brand-primary bg-brand-primary/5 px-3 py-2 rounded-lg border border-brand-primary/10">
                                    <strong>Requirement:</strong> Requires downloading the MIPS license management package and running as an administrator.
                                </div>
                            </div>

                            <div className="space-y-6">
                                {/* Linux */}
                                <div className="space-y-3 border border-border p-4 rounded-xl">
                                    <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider bg-neutral-20 dark:bg-neutral-100 px-2 py-0.5 rounded">
                                        Linux (Shell)
                                    </span>
                                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                                        Go to the package folder, start the FLEXnet Licensing Service, and run the <code>lmhost</code> command:
                                    </p>

                                    <div className="space-y-2">
                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                            <code className="text-neutral-700 dark:text-neutral-400">sudo install_fnp --cert</code>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCommand("sudo install_fnp --cert")}
                                                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            >
                                                {copiedCommand === "sudo install_fnp --cert" ? (
                                                    <Check className="w-4 h-4 text-green-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>

                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                            <div>
                                                <div className="text-[10px] text-neutral-400 uppercase mb-0.5">Amazon AWS</div>
                                                <code className="text-neutral-700 dark:text-neutral-400">lmhost -ptype AMZ -eip</code>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCommand("lmhost -ptype AMZ -eip")}
                                                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            >
                                                {copiedCommand === "lmhost -ptype AMZ -eip" ? (
                                                    <Check className="w-4 h-4 text-green-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>

                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                            <div>
                                                <div className="text-[10px] text-neutral-400 uppercase mb-0.5">Other Clouds</div>
                                                <code className="text-neutral-700 dark:text-neutral-400">lmhost -ptype VM -uuid</code>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCommand("lmhost -ptype VM -uuid")}
                                                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            >
                                                {copiedCommand === "lmhost -ptype VM -uuid" ? (
                                                    <Check className="w-4 h-4 text-green-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                    <p className="text-xs text-neutral-500">
                                        Use the entire returned string (excluding quotes) as your host ID.
                                    </p>
                                </div>

                                {/* Windows */}
                                <div className="space-y-3 border border-border p-4 rounded-xl">
                                    <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider bg-neutral-20 dark:bg-neutral-100 px-2 py-0.5 rounded">
                                        Windows (PowerShell)
                                    </span>
                                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                                        Go to the package folder, start the FLEXnet Licensing Service, and run the <code>lmhost</code> command:
                                    </p>

                                    <div className="space-y-2">
                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                            <code className="text-neutral-700 dark:text-neutral-400">installanchorservice mipslmd all</code>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCommand("installanchorservice mipslmd all")}
                                                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            >
                                                {copiedCommand === "installanchorservice mipslmd all" ? (
                                                    <Check className="w-4 h-4 text-green-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>

                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                            <div>
                                                <div className="text-[10px] text-neutral-400 uppercase mb-0.5">Amazon AWS</div>
                                                <code className="text-neutral-700 dark:text-neutral-400">lmhost -ptype AMZ -eip</code>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCommand("lmhost -ptype AMZ -eip")}
                                                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            >
                                                {copiedCommand === "lmhost -ptype AMZ -eip" ? (
                                                    <Check className="w-4 h-4 text-green-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>

                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                            <div>
                                                <div className="text-[10px] text-neutral-400 uppercase mb-0.5">Other Clouds</div>
                                                <code className="text-neutral-700 dark:text-neutral-400">lmhost -ptype VM -uuid</code>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCommand("lmhost -ptype VM -uuid")}
                                                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            >
                                                {copiedCommand === "lmhost -ptype VM -uuid" ? (
                                                    <Check className="w-4 h-4 text-green-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                    <p className="text-xs text-neutral-500">
                                        Use the entire returned string (excluding quotes) as your host ID.
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            {/* <div className="px-6 py-4 border-t border-neutral-200 dark:border-neutral-800 flex justify-end bg-neutral-50 dark:bg-neutral-900/50">
                <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setIsHostIdModalOpen(false)}
                    className="px-5 py-2 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50 text-neutral-700 dark:text-neutral-300 text-sm font-semibold rounded-xl transition-all"
                >
                    Close
                </Button>
            </div> */}
        </Modal>
    );
}
