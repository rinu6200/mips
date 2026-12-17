"use client";

import { API_ENDPOINTS } from '@/config/api';
import { http } from '@/lib/http';

import React, { useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '../layout/DashboardLayout';
import { PageHeader } from '../layout/PageHeader';
import { PageContent } from '../layout/PageContent';
import { SettingsTabs } from './SettingsTabs';

import { Info } from 'lucide-react';
import {
    Button,
    Card,
    Flex,
    Input,
    Text,
    Title,
    Badge,
    Spin,
    DataTable,
    Column,
    MultiSelect
} from '@/components/ui';
import { useUserSession } from '@/hooks/useUserSession';
import { ArtifactoryTokensTabContent } from './ArtifactoryTokensTabContent';

import { useTicketOptions } from '@/hooks/useTicketOptions';
import { ACCOUNT_TYPE_CUSTOMER } from '@/config/constants';

type AccountProfile = {
    displayName: string;
    firstName: string;
    lastName: string;
    phoneNumber: string;
    email: string;
    jobRole: string;
    streetAddress: string;
    city: string;
    stateOrProvince: string;
    postalCode: string;
    countryOrRegion: string;
};

const EMPTY_PROFILE: AccountProfile = {
    displayName: '',
    firstName: '',
    lastName: '',
    phoneNumber: '',
    email: '',
    jobRole: '',
    streetAddress: '',
    city: '',
    stateOrProvince: '',
    postalCode: '',
    countryOrRegion: '',
};

export function AccountSettingsPage() {
    const [activeTab, setActiveTab] = useState<'general' | 'site_id' | 'download_hub'>('general');
    const [profile, setProfile] = useState<AccountProfile>(EMPTY_PROFILE);
    const [initialProfile, setInitialProfile] = useState<AccountProfile>(EMPTY_PROFILE);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const { user, loading: sessionLoading } = useUserSession();
    const isReadOnly = sessionLoading || Boolean(user?.isImpersonating);
    const [siteIds, setSiteIds] = useState<string[]>([]);
    const [siteNames, setSiteNames] = useState<Record<string, string>>({});
    const [siteLoading, setSiteLoading] = useState(false);
    const [siteError, setSiteError] = useState('');
    const [productParentOptions, setProductParentOptions] = useState<
        { value: string; label: string }[]
    >([]);
    const [productChildOptions, setProductChildOptions] = useState<
        Record<string, { value: string; label: string }[]>
    >({});
    const [initialProductL1s, setInitialProductL1s] = useState<string[]>([]);
    const [initialProductL2s, setInitialProductL2s] = useState<
        Record<string, string[]>
    >({});
    const [selectedProductL1s, setSelectedProductL1s] = useState<string[]>([]);
    const [selectedProductL2s, setSelectedProductL2s] = useState<
        Record<string, string[]>
    >({});
    const { fetchBulkOptions, fetchJiraConfig } = useTicketOptions();

    useEffect(() => {
        const loadProductHierarchy = async () => {
            try {
                const config = await fetchJiraConfig();

                const requestTypeId =
                    config?.support_request_type_id;

                if (!requestTypeId) {
                    return;
                }

                const bulkData = await fetchBulkOptions(
                    requestTypeId
                );

                const hierarchyOptions =
                    bulkData["product-hierarchy"] || [];

                const parents = hierarchyOptions.map((h: any) => ({
                    value: h.value,
                    label: h.label,
                }));

                const childrenMap: Record<
                    string,
                    { value: string; label: string }[]
                > = {};

                hierarchyOptions.forEach((h: any) => {
                    if (Array.isArray(h.children)) {
                        childrenMap[h.value] = h.children.map((c: any) => ({
                            value: (
                                c.id ||
                                c.value ||
                                ""
                            ).toString(),
                            label:
                                c.label ||
                                c.name ||
                                c.value ||
                                "Unknown",
                        }));
                    }
                });

                setProductParentOptions(parents);
                setProductChildOptions(childrenMap);
            } catch (error) {
                console.error(
                    "Failed to load product hierarchy",
                    error
                );
            }
        };

        loadProductHierarchy();
    }, [fetchBulkOptions, fetchJiraConfig]);

    useEffect(() => {
        if (activeTab === 'site_id' && user?.groups) {
            const fetchSiteIds = async () => {
                setSiteLoading(true);
                setSiteError('');
                try {
                    const promises = user.groups.map(async (groupId) => {
                        const response = await http.get(API_ENDPOINTS.ADMIN_GROUP_NAME(groupId), {cache: 'no-store'});
                        if (!response.ok) {
                            return null;
                        }
                        const data = await response.json();
                        return data?.displayName || data?.name || null;
                    });

                    const groupNames = await Promise.all(promises);

                    const extractedSiteIds = groupNames.reduce((acc, name) => {
                        if (name) {
                            const match = name.match(/^partner-.*-(?:pyrenees|mips)-(.+)$/i);
                            if (match && match[1]) {
                                acc.push(match[1]);
                            }
                        }
                        return acc;
                    }, [] as string[]);

                    setSiteIds(extractedSiteIds);

                    if (extractedSiteIds.length > 0) {
                        try {
                            const res = await http.post(API_ENDPOINTS.ADMIN_SITE_NAMES_BATCH, { siteIds: extractedSiteIds }, { cache: 'no-store'});
                            if (res.ok) {
                                const data = await res.json();
                                setSiteNames(data?.siteNames || {});
                            }
                        } catch {
                            // Non-fatal - badges just render without names
                        }
                    }
                } catch (err: any) {
                    setSiteError('Failed to fetch Site IDs');
                } finally {
                    setSiteLoading(false);
                }
            };

            fetchSiteIds();
        }
    }, [activeTab, user?.groups]);

    const isDirty = useMemo(
        () => JSON.stringify(profile) !== JSON.stringify(initialProfile),
        [profile, initialProfile]
    );

    const notificationPreferencesDirty = useMemo(
        () =>
            JSON.stringify(selectedProductL1s) !==
            JSON.stringify(initialProductL1s) ||
            JSON.stringify(selectedProductL2s) !==
            JSON.stringify(initialProductL2s),
        [
            selectedProductL1s,
            selectedProductL2s,
            initialProductL1s,
            initialProductL2s,
        ]
    );

    const handleProductL1Change = (
        selectedValues: string[]
    ) => {
        setSelectedProductL1s(selectedValues);

        setSelectedProductL2s((prev) => {
            const updated: Record<string, string[]> = {};

            selectedValues.forEach((l1Id) => {
                updated[l1Id] = prev[l1Id] || [];
            });

            return updated;
        });
    };

    const fetchProfile = async () => {
        setLoading(true);
        setError('');
        setSuccess('');

        try {
            const response = await http.get(API_ENDPOINTS.AUTH_PROFILE,{cache: 'no-store'});

            const data = await response.json();
            if (!response.ok) {
                throw new Error(data?.detail || 'Failed to load account profile');
            }

            const nextProfile: AccountProfile = {
                displayName: data?.profile?.displayName || '',
                firstName: data?.profile?.firstName || '',
                lastName: data?.profile?.lastName || '',
                phoneNumber: data?.profile?.phoneNumber || '',
                email: data?.profile?.email || '',
                jobRole: data?.profile?.jobRole || '',
                streetAddress: data?.profile?.streetAddress || '',
                city: data?.profile?.city || '',
                stateOrProvince: data?.profile?.stateOrProvince || '',
                postalCode: data?.profile?.postalCode || '',
                countryOrRegion: data?.profile?.countryOrRegion || '',
            };

            setProfile(nextProfile);
            setInitialProfile(nextProfile);
        } catch (err: any) {
            setError(err?.message || 'Failed to load account profile');
        } finally {
            setLoading(false);
        }
    };
    const loadNotificationPreferences = async () => {
        /* istanbul ignore next */
        if (!user?.accountId) {
            return;
        }

        try {
            const response = await http.get(
                API_ENDPOINTS.GET_NOTIFICATION_PREFERENCES(user.accountId)
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data?.detail ||
                    'Failed to load notification preferences'
                );
            }

            const preferences =
                data?.notificationPreferences || [];

            const l1s: string[] = [];

            const l2s: Record<string, string[]> = {};

            preferences.forEach((pref: any) => {
                l1s.push(pref.l1Id);

                l2s[pref.l1Id] =
                    pref.allL2
                        ? []
                        : pref.l2Ids || [];
            });

            setSelectedProductL1s(l1s);
            setSelectedProductL2s(l2s);

            setInitialProductL1s(l1s);
            setInitialProductL2s(l2s);

        } catch (error) {
            console.error(
                'Failed to load notification preferences',
                error
            );
        }
    };

    useEffect(() => {
        fetchProfile();
    }, []);

    useEffect(() => {
        if (user?.accountId) {
            loadNotificationPreferences();
        }
    }, [user?.accountId]);

    const handleChange = (field: keyof AccountProfile, value: string) => {
        setProfile((prev) => ({ ...prev, [field]: value }));
        if (error) setError('');
        if (success) setSuccess('');
    };
    const saveNotificationPreferences = async () => {
        const notificationPreferences =
            selectedProductL1s.map((l1Id) => {
                const l2Ids =
                    selectedProductL2s[l1Id] || [];

                if (l2Ids.length === 0) {
                    return {
                        l1Id,
                        allL2: true,
                    };
                }

                return {
                    l1Id,
                    allL2: false,
                    l2Ids,
                };
            });

        const response = await http.put(
            API_ENDPOINTS.NOTIFICATION_PREFERENCES,
            { accountId: user?.accountId, notificationPreferences }
        );

        const data = await response.json();
        if (!response.ok) {
            throw new Error(
                data?.detail ||
                'Failed to save notification preferences'
            );
        }

        setInitialProductL1s([
            ...selectedProductL1s,
        ]);

        setInitialProductL2s({
            ...selectedProductL2s,
        });
    };
    const handleSave = async () => {
        if (isReadOnly) {
            setError('Account settings cannot be changed in Customer View.');
            return;
        }
        /* istanbul ignore next */
        if (saving) {
            return;
        }

        /* istanbul ignore next */
        if (
            !isDirty &&
            !notificationPreferencesDirty
        ) {
            return;
        }
        setSaving(true);
        setError('');
        setSuccess('');

        try {
            if (isDirty) {
                const response = await http.put(API_ENDPOINTS.AUTH_PROFILE, {
                    displayName: profile.displayName,
                    firstName: profile.firstName,
                    lastName: profile.lastName,
                    phoneNumber: profile.phoneNumber,
                    jobRole: profile.jobRole,
                    streetAddress: profile.streetAddress,
                    city: profile.city,
                    stateOrProvince: profile.stateOrProvince,
                    postalCode: profile.postalCode,
                    countryOrRegion: profile.countryOrRegion,
                });

                const data = await response.json();
                if (!response.ok) {
                    throw new Error(data?.detail || 'Failed to save account profile');
                }

                const savedProfile: AccountProfile = {
                    displayName: data?.profile?.displayName || '',
                    firstName: data?.profile?.firstName || '',
                    lastName: data?.profile?.lastName || '',
                    phoneNumber: data?.profile?.phoneNumber || '',
                    email: data?.profile?.email || profile.email,
                    jobRole: data?.profile?.jobRole || '',
                    streetAddress: data?.profile?.streetAddress || '',
                    city: data?.profile?.city || '',
                    stateOrProvince: data?.profile?.stateOrProvince || '',
                    postalCode: data?.profile?.postalCode || '',
                    countryOrRegion: data?.profile?.countryOrRegion || '',
                };

                setProfile(savedProfile);
                setInitialProfile(savedProfile);
            }
            if (notificationPreferencesDirty) {
                await saveNotificationPreferences();
            }
            setSuccess('Account settings saved successfully.');
        } catch (err: any) {
            setError(err?.message || 'Failed to save account profile');
        } finally {
            setSaving(false);
        }
    };

    return (
        <DashboardLayout>
            <PageHeader className="px-6 md:px-8 py-4 md:py-6">
                <Title level={1}>Account Settings</Title>
            </PageHeader>

          <PageContent className="w-full px-4 md:px-8 py-4 md:py-8">
                <Card className="w-full p-0 overflow-hidden">
                    <SettingsTabs activeTab={activeTab} setActiveTab={setActiveTab} />
                    {user?.isImpersonating && (
                        <p role="status" className="px-6 pt-4 text-sm text-muted-foreground">
                            Account settings are read-only in Customer View.
                        </p>
                    )}

                    <div className="min-h-[200px]">
                        {activeTab === 'general' && (
                            <fieldset aria-label="Account settings" disabled={isReadOnly} className="min-w-0">
                            <Flex direction="column">
                                <div className="p-6 md:p-8 flex flex-col gap-6">
                                    {error && (
                                        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                                            <Text size="sm" color="danger" weight="medium">
                                                {error}
                                            </Text>
                                        </div>
                                    )}
                                    {success && (
                                        <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3">
                                            <Text size="sm" color="success" weight="medium">
                                                {success}
                                            </Text>
                                        </div>
                                    )}

                                    <div className="rounded-2xl border border-neutral-200 p-5 md:p-6">
                                        <Title level={3}>Profile Information</Title>
                                        <Text size="sm" color="neutral-500" className="mt-1 mb-5">
                                            {user?.isImpersonating ? 'Profile details cannot be edited in Customer View.' : 'You can edit all fields except your email id.'}
                                        </Text>

                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <Input
                                                id="displayName"
                                                label="Display Name"
                                                required
                                                value={profile.displayName}
                                                onChange={(e) => handleChange('displayName', e.target.value)}
                                                disabled={loading || saving}
                                            />

                                            <Input
                                                id="jobRole"
                                                label="Job role"
                                                value={profile.jobRole}
                                                onChange={(e) => handleChange('jobRole', e.target.value)}
                                                disabled={loading || saving}
                                            />

                                            <Input
                                                id="firstName"
                                                label="First name"
                                                value={profile.firstName}
                                                onChange={(e) => handleChange('firstName', e.target.value)}
                                                disabled={loading || saving}
                                            />

                                            <Input
                                                id="lastName"
                                                label="Last name"
                                                value={profile.lastName}
                                                onChange={(e) => handleChange('lastName', e.target.value)}
                                                disabled={loading || saving}
                                            />

                                            <Input
                                                id="phoneNumber"
                                                label="Phone number"
                                                value={profile.phoneNumber}
                                                onChange={(e) => handleChange('phoneNumber', e.target.value)}
                                                disabled={loading || saving}
                                            />

                                            <Input
                                                id="email"
                                                label="Email id"
                                                type="email"
                                                value={profile.email}
                                                disabled
                                            />
                                        </div>
                                    </div>

                                    <div className="rounded-2xl border border-neutral-200 p-5 md:p-6">
                                        <Title level={3}>Contact Information</Title>
                                        <Text size="sm" color="neutral-500" className="mt-1 mb-5">
                                            Address details are synced to your Entra ID profile.
                                        </Text>

                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="md:col-span-2">
                                                <Input
                                                    id="streetAddress"
                                                    label="Street address"
                                                    value={profile.streetAddress}
                                                    onChange={(e) => handleChange('streetAddress', e.target.value)}
                                                    disabled={loading || saving}
                                                />
                                            </div>

                                            <Input
                                                id="city"
                                                label="City"
                                                value={profile.city}
                                                onChange={(e) => handleChange('city', e.target.value)}
                                                disabled={loading || saving}
                                            />

                                            <Input
                                                id="stateOrProvince"
                                                label="State or province"
                                                value={profile.stateOrProvince}
                                                onChange={(e) => handleChange('stateOrProvince', e.target.value)}
                                                disabled={loading || saving}
                                            />

                                            <Input
                                                id="postalCode"
                                                label="ZIP or postal code"
                                                value={profile.postalCode}
                                                onChange={(e) => handleChange('postalCode', e.target.value)}
                                                disabled={loading || saving}
                                            />

                                            <Input
                                                id="countryOrRegion"
                                                label="Country or region"
                                                value={profile.countryOrRegion}
                                                onChange={(e) => handleChange('countryOrRegion', e.target.value)}
                                                disabled={loading || saving}
                                            />
                                        </div>
                                    </div>
                                    {user?.accountType !== ACCOUNT_TYPE_CUSTOMER && (
                                        <div className="rounded-2xl border border-neutral-200 p-5 md:p-6">
                                            <div className="flex items-center gap-1.5">
                                                <Title level={3}>
                                                    Product Notification Preferences
                                                </Title>
                                                <div className="relative group inline-flex">
                                                    <Info className="w-4 h-4 text-[#FF6012] cursor-help" />
                                                    <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-2 w-64 rounded-lg bg-gray-100 px-3 py-2 text-xs text-orange-600 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                                                        Product L2 is optional — leaving it empty for a given L1 includes all its L2 products.
                                                        <div className="absolute left-1/2 -translate-x-1/2 top-full w-2 h-2 bg-neutral-800 rotate-45" />
                                                    </div>
                                                </div>
                                            </div>

                                            <Text
                                                size="sm"
                                                color="neutral-500"
                                                className="mt-1 mb-5"
                                            >
                                                Select the products for which you would like to
                                                receive notifications.
                                            </Text>

                                            <div className="space-y-4">
                                                <MultiSelect
                                                    label="Product L1"
                                                    placeholder="Select Product L1"
                                                    options={productParentOptions}
                                                    value={selectedProductL1s}
                                                    onChange={handleProductL1Change}
                                                    disabled={isReadOnly}
                                                />

                                                {selectedProductL1s.map((l1Id) => {
                                                    const parentLabel =
                                                        productParentOptions.find(
                                                            (p) => p.value === l1Id
                                                        )?.label || l1Id;

                                                    return (
                                                        <MultiSelect
                                                            key={l1Id}
                                                            label={`${ parentLabel } - Product L2`}
                                                            placeholder={`Select ${ parentLabel } Product L2`}
                                                            options={productChildOptions[l1Id] || []}
                                                            value={selectedProductL2s[l1Id] || []}
                                                            disabled={isReadOnly}
                                                            onChange={(values) =>
                                                                setSelectedProductL2s((prev) => ({
                                                                    ...prev,
                                                                    [l1Id]: values,
                                                                }))
                                                            }
                                                        />
                                                    );
                                                })}
                                            </div>
                                        </div>)}

                                </div>

                                <Flex align="center" justify="between" className="px-6 md:px-8 py-4 border-t border-neutral-200 bg-neutral-10">
                                    <Text size="sm" color="neutral-500" weight="medium">
                                        {(isDirty || notificationPreferencesDirty)
                                            ? 'You have unsaved changes'
                                            : 'All changes saved'}
                                    </Text>

                                    <Button onClick={handleSave} size="md" disabled={
                                        loading ||
                                        isReadOnly ||
                                        saving ||
                                        (!isDirty && !notificationPreferencesDirty)
                                    }>
                                        {saving ? 'Saving...' : 'Save Changes'}
                                    </Button>
                                </Flex>
                            </Flex>
                            </fieldset>
                        )}

                        {activeTab === 'site_id' && (
                            <Flex direction="column" className="p-6 md:p-8">
                                <div className="rounded-2xl border border-neutral-200 p-5 md:p-6">
                                    <Title level={3}>Site IDs</Title>
                                    <Text size="sm" color="neutral-500" className="mt-1 mb-5">
                                        Your assigned Site IDs retrieved from Entra ID groups.
                                    </Text>

                                    {siteLoading ? (
                                        <Flex align="center" className="py-2 gap-2">
                                            <Spin size="sm" />
                                            <Text color="neutral-500">Loading your Site IDs...</Text>
                                        </Flex>
                                    ) : siteError ? (
                                        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                                            <Text size="sm" color="danger" weight="medium">
                                                {siteError}
                                            </Text>
                                        </div>
                                    ) : siteIds.length > 0 ? (
                                        <div className="flex flex-col gap-3">
                                            <Text weight="medium">You belong to the following SiteIDs:</Text>
                                            <Flex wrap="wrap" className="mt-1 gap-2">
                                                {siteIds.map((siteId, idx) => (
                                                    <Badge key={idx} variant="primary-light" size="md">
                                                        {siteId}{siteNames[siteId] ? ` (${siteNames[siteId]})` : ''}
                                                    </Badge>
                                                ))}
                                            </Flex>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-3">
                                            <Text>You do not belong to any SiteIDs</Text>
                                        </div>
                                    )}
                                </div>
                            </Flex>
                        )}
                        {user?.accountType !== ACCOUNT_TYPE_CUSTOMER && activeTab === 'download_hub' && (
                            user?.isImpersonating
                                ? <Text>Token management is unavailable in Customer View.</Text>
                                : <ArtifactoryTokensTabContent />
                        )}
                    </div>
                </Card>
            </PageContent>
        </DashboardLayout>
    );
}





