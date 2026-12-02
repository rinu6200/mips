import '@testing-library/jest-dom';

// Polyfill ResizeObserver for JSDOM
if (typeof window !== 'undefined') {
    class MockResizeObserver {
        observe = jest.fn();
        unobserve = jest.fn();
        disconnect = jest.fn();
    }
    window.ResizeObserver = window.ResizeObserver || MockResizeObserver;
    // @ts-ignore
    global.ResizeObserver = global.ResizeObserver || MockResizeObserver;

    // Polyfill IntersectionObserver for JSDOM
    class MockIntersectionObserver {
        observe = jest.fn();
        unobserve = jest.fn();
        disconnect = jest.fn();
    }
    window.IntersectionObserver = window.IntersectionObserver || MockIntersectionObserver;
    // @ts-ignore
    global.IntersectionObserver = global.IntersectionObserver || MockIntersectionObserver;

    // Polyfill matchMedia
    Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: jest.fn().mockImplementation(query => ({
            matches: false,
            media: query,
            onchange: null,
            addListener: jest.fn(),
            removeListener: jest.fn(),
            addEventListener: jest.fn(),
            removeEventListener: jest.fn(),
            dispatchEvent: jest.fn(),
        })),
    });
}

// Polyfill global fetch for Node/JSDOM if not present
if (!global.fetch) {
    // @ts-ignore
    global.fetch = jest.fn().mockImplementation(() =>
        Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({}),
            text: () => Promise.resolve(''),
            headers: new Headers(),
        })
    );
}

// Default mock for access permissions to prevent React Query errors in components using Header/Layout
jest.mock('@/hooks/useAccessPermissions', () => ({
    MY_ACCESS_PERMISSIONS_KEY: ["access-permissions", "me"],
    ACCESS_APPROVALS_KEY: ["access-permissions", "approvals"],
    ACCESS_APPROVAL_HISTORY_KEY: ["access-permissions", "approvals", "history"],
    useMyAccessPermissions: jest.fn(() => ({ data: null, isLoading: false })),
    useIsAccessApprover: jest.fn(() => ({ data: false, isLoading: false })),
    useCreateAccessPermissionRequest: jest.fn(() => ({ mutateAsync: jest.fn() })),
    useAccessApprovals: jest.fn(() => ({ data: { pending: [], failed: [] }, isLoading: false, isFetching: false, refetch: jest.fn() })),
    useAccessApprovalHistory: jest.fn(() => ({ data: undefined, isLoading: false, hasNextPage: false, fetchNextPage: jest.fn(), refetch: jest.fn() })),
    useDecideAccessPermission: jest.fn(() => ({ mutateAsync: jest.fn() })),
    useRetryAccessPermission: jest.fn(() => ({ mutateAsync: jest.fn() })),
}));

// Default mock for admin access
jest.mock('@/hooks/useAdminAccess', () => ({
    useAdminAccess: () => ({ canAccessAdminPanel: false, canAccessAdminTools: false }),
}));

// Default mock for release notes
jest.mock('@/data/releaseNotes/useReleaseNotes', () => ({
    useReleaseNotes: () => ({ data: [], isLoading: false }),
}));

// Default mock for JiraContext
jest.mock('@/context/JiraContext', () => ({
    useJira: () => ({ hasAccess: true, organization: null, organizations: [], isOrgLoading: false }),
    JiraProvider: ({ children }: any) => children,
}));

// Default mock for UploadContext
jest.mock('@/context/UploadContext', () => ({
    useUploadManager: () => ({
        startUploadJob: jest.fn(),
    }),
    UploadProvider: ({ children }: any) => children,
}));

// Default mock for Toast
jest.mock('@/components/ui/Toast/Toast', () => ({
    useToast: () => ({
        showToast: jest.fn(),
        hideToast: jest.fn(),
        toasts: [],
    }),
    ToastProvider: ({ children }: any) => children,
}));
