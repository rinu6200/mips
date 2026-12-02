/* eslint-disable react/no-unescaped-entities */
"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { TagInput } from '@/components/ui/TagInput/TagInput';
import { RichTextEditor, Attachment } from '@/components/ui/RichTextEditor/RichTextEditor';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    Button,
    Input,
    Select,
    Grid,
    Title,
    Text,
    Space,
    Logo,
    Label,
    Flex,
    Avatar,
    RadioGroup
} from '@/components/ui';

export default function CreateKnowledgeBase() {
    const router = useRouter();

    useEffect(() => {
        document.title = 'Atlas Portal Knowledge Base';
    }, []);

    const [title, setTitle] = useState('Clock domain crossing in peripheral bus initialization');
    const [products, setProducts] = useState<string[]>(['CPU M7800']);
    const [destination, setDestination] = useState('/Troubleshooting');
    const [tags, setTags] = useState<string[]>(['Peripheral Bus', 'CPU M7800', 'Integration']);
    const [visibility, setVisibility] = useState('Internal Only (MIPS Staff)');

    const defaultEditorContent = `
        <h2>Problem Description</h2>
        <p>When attempting to initialize the peripheral bus on the CPU M7800, the system encounters timing errors with error code 0x4A3B. This issue occurs specifically during the initialization sequence when the peripheral clock domain crosses with the main CPU clock domain.</p>
        <h2>Root Cause</h2>
        <p>The peripheral bus initialization timing failure is caused by a clock domain crossing issue. When the CPU core operates at high frequencies (>1GHz), the timing...</p>
        <h2>Solution</h2>
        <p></p>
        <h2>References</h2>
        <p></p>
    `;

    const [editorContent, setEditorContent] = useState(defaultEditorContent);
    const [attachments, setAttachments] = useState<Attachment[]>([]);

    const visibilityOptions = [
        { label: 'Internal Only (MIPS Staff)', value: 'Internal Only (MIPS Staff)' },
        { label: 'All Customers with this product', value: 'All Customers with this product' },
        { label: 'Specific Customers', value: 'Specific Customers' },
    ];

    const destinationOptions = [
        { value: "/Troubleshooting", label: "/Troubleshooting" },
        { value: "/Guides", label: "/Guides" },
        { value: "/Known Issues", label: "/Known Issues" },
    ];

    return (
        <div className="min-h-[100dvh] bg-neutral-10 pb-32">
            <div className="max-w-[1400px] mx-auto py-5 px-4 md:px-8">
                {/* Header Section */}
                <SectionHeader
                    title="Convert to Knowledge Base Page"
                    subtitle="1457 - Integration error with peripheral bus"
                    icon={<Logo width="137" height="32" iconClassName="-ml-1" />}
                    actions={
                        <>
                            <Button
                                variant="ghost"
                                onClick={() => router.back()}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="primary"
                            >
                                Publish Article
                            </Button>
                        </>
                    }
                />

                {/* Main Content Areas */}
                <Grid cols={{ base: 1, lg: 12 }} gap={24} align="start" className='max-w-[1240px] mx-auto'>
                    {/* Left Column - Form Settings */}
                    <Card className="lg:col-span-4 !bg-transparent" shadow="none">
                        <CardHeader>
                            <CardTitle>Page Settings</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Space direction="vertical" size="lg" fullWidth>
                                {/* Title */}
                                <Input
                                    label="Title"
                                    required
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="e.g. Clock domain crossing in peripheral bus initialization"
                                />

                                {/* Applicable Products */}
                                <Space direction="vertical" size="sm" fullWidth>
                                    <Label required>Applicable products</Label>
                                    <TagInput
                                        value={products}
                                        onChange={setProducts}
                                        placeholder="Add product"
                                    />
                                </Space>

                                {/* Destination Folder */}
                                <Select
                                    label="Destination folder"
                                    required
                                    value={destination}
                                    onValueChange={(val) => setDestination(val)}
                                    options={destinationOptions}
                                />

                                {/* Tags */}
                                <Space direction="vertical" size="sm" fullWidth>
                                    <Label>Tags</Label>
                                    <TagInput
                                        value={tags}
                                        onChange={setTags}
                                        placeholder="Add tag"
                                    />
                                </Space>

                                {/* Visibility */}
                                <Space direction="vertical" size="md" fullWidth>
                                    <Label required>Visibility</Label>
                                    <RadioGroup
                                        options={visibilityOptions}
                                        value={visibility}
                                        onChange={setVisibility}
                                    />
                                </Space>
                            </Space>
                        </CardContent>
                    </Card>

                    {/* Right Column - Page Editor */}
                    <Card className="lg:col-span-8" shadow="sm">
                        <CardHeader>
                            <CardTitle>Page Editor</CardTitle>
                        </CardHeader>
                        <CardContent>
                            {/* Editor Context Metadata */}
                            <div className="mb-6">
                                <Title level={1}>{title || 'Untitled Article'}</Title>
                                <Flex align="center" gap="md" wrap="wrap">
                                    <Flex align="center" gap="sm">
                                        <Avatar size="xs" initials="MJ" />
                                        <Text size="sm" weight="semibold">By Matt Johnson</Text>
                                    </Flex>

                                    <Flex align="center" gap="sm">
                                        <div className="w-2 h-2 rounded-full bg-yellow-400"></div>
                                        <Text size="sm" weight="semibold">Rough draft</Text>
                                    </Flex>

                                    <Flex align="center" gap="sm">
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-neutral-400">
                                            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
                                            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
                                        </svg>
                                        <Text size="sm" weight="semibold">2 min</Text>
                                    </Flex>
                                </Flex>
                            </div>

                            {/* Rich Text Editor */}
                            <div className="min-h-[400px]">
                                <RichTextEditor
                                    value={editorContent}
                                    onChange={setEditorContent}
                                    attachments={attachments}
                                    onAttachmentsChange={setAttachments}
                                />
                            </div>
                        </CardContent>
                    </Card>
                </Grid>
            </div>
        </div>
    );
}
