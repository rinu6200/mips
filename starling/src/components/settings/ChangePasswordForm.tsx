"use client";

import React from 'react';
import {
    Alert,
    Button,
    Card,
    Flex,
    Grid,
    Input,
    Text,
    Title
} from '@/components/ui';

export function ChangePasswordForm() {
    return (
        <Flex direction="column">
            <div className="p-8">
                <Grid cols={12} gap="24">
                    {/* Inputs */}
                    <div className="col-span-12 lg:col-span-6 flex flex-col gap-6 max-w-md">
                        <Input
                            id="currentPassword"
                            label="Current Password"
                            type="password"
                            required
                        />
                        <Input
                            id="newPassword"
                            label="New Password"
                            type="password"
                            required
                        />
                        <Input
                            id="confirmPassword"
                            label="Confirm New Password"
                            type="password"
                            required
                        />
                    </div>

                    {/* Rules Panel */}
                    <div className="col-span-12 lg:col-span-6">
                        <Alert variant="info" title="New password must contain:">
                            <Flex direction="column" gap="2">
                                {[
                                    "At least 8 characters",
                                    "At least 1 lowercase character",
                                    "At least 1 uppercase character",
                                    "At least 1 number or special character"
                                ].map((rule, idx) => (
                                    <Flex key={idx} align="center" gap="3">
                                        <div className="w-1.5 h-1.5 rounded-full bg-neutral-400 shrink-0 mr-2" />
                                        <Text size="sm" weight="medium">{rule}</Text>
                                    </Flex>
                                ))}
                            </Flex>
                        </Alert>
                    </div>
                </Grid>
            </div>

            {/* Footer */}
            <Flex justify="end" className="px-8 py-5 border-t border-border bg-neutral-10">
                <Button size="md">
                    Change Password
                </Button>
            </Flex>
        </Flex>
    );
}
