import {
    getNavAccessType,
    shouldHideLimitedNavItem,
    shouldHideNavItemForEvalOnlyUser,
    getLimitedNavSingleGroupIds,
    DEFAULT_EVAL_LICENSE_REQUESTER_GROUP_ID,
    DEFAULT_ACCESS_REQUEST_USERS_GROUP_ID,
} from '@/utils/navAccess';

describe('navAccess utility', () => {
    describe('getLimitedNavSingleGroupIds', () => {
        it('returns default group IDs when config is omitted', () => {
            const ids = getLimitedNavSingleGroupIds(null);
            expect(ids.has(DEFAULT_EVAL_LICENSE_REQUESTER_GROUP_ID)).toBe(true);
            expect(ids.has(DEFAULT_ACCESS_REQUEST_USERS_GROUP_ID)).toBe(true);
        });

        it('returns custom group IDs from config', () => {
            const ids = getLimitedNavSingleGroupIds({
                eval_license_requester_group_id: 'custom-eval',
                access_request_users_group_id: 'custom-access',
            });
            expect(ids.has('custom-eval')).toBe(true);
            expect(ids.has('custom-access')).toBe(true);
        });
    });

    describe('getNavAccessType', () => {
        const config = {
            eval_license_requester_group_id: 'eval-group-id',
            access_request_users_group_id: 'access-group-id',
        };

        it('returns NORMAL if groups is null, undefined, or empty', () => {
            expect(getNavAccessType(null, config)).toBe('NORMAL');
            expect(getNavAccessType(undefined, config)).toBe('NORMAL');
            expect(getNavAccessType([], config)).toBe('NORMAL');
        });

        it('returns NORMAL if config IDs are missing or blank', () => {
            expect(getNavAccessType(['access-group-id'], null)).toBe('NORMAL');
            expect(getNavAccessType(['access-group-id'], { eval_license_requester_group_id: '' } as any)).toBe('NORMAL');
            expect(getNavAccessType(['access-group-id'], { eval_license_requester_group_id: 'eval', access_request_users_group_id: '  ' })).toBe('NORMAL');
        });

        it('returns ACCESS_ONLY if user has only access group', () => {
            expect(getNavAccessType([' access-group-id '], config)).toBe('ACCESS_ONLY');
        });

        it('returns EVAL_USER if user has only eval group', () => {
            expect(getNavAccessType([' eval-group-id '], config)).toBe('EVAL_USER');
        });

        it('returns EVAL_USER if user has both access and eval groups', () => {
            expect(getNavAccessType(['access-group-id', 'eval-group-id'], config)).toBe('EVAL_USER');
        });

        it('returns NORMAL for multiple other groups or mismatch', () => {
            expect(getNavAccessType(['other-group'], config)).toBe('NORMAL');
            expect(getNavAccessType(['access-group-id', 'eval-group-id', 'other-group'], config)).toBe('NORMAL');
        });

        it('preserves ACCESS_ONLY and EVAL_USER when training_video_access_group_id is also present', () => {
            const configWithTraining = {
                ...config,
                training_video_access_group_id: 'training-group-id',
            };
            expect(getNavAccessType(['access-group-id', 'training-group-id'], configWithTraining)).toBe('ACCESS_ONLY');
            expect(getNavAccessType(['eval-group-id', 'training-group-id'], configWithTraining)).toBe('EVAL_USER');
            expect(
                getNavAccessType(['access-group-id', 'eval-group-id', 'training-group-id'], configWithTraining)
            ).toBe('EVAL_USER');
        });
    });

    describe('shouldHideLimitedNavItem & shouldHideNavItemForEvalOnlyUser', () => {
        it('returns false when useLimitedNav is false', () => {
            expect(shouldHideLimitedNavItem('/admin', false)).toBe(false);
            expect(shouldHideNavItemForEvalOnlyUser('/admin', false)).toBe(false);
        });

        it('returns true for restricted paths when useLimitedNav is true', () => {
            expect(shouldHideLimitedNavItem('/admin', true)).toBe(true);
            expect(shouldHideLimitedNavItem('/knowledge-base', true)).toBe(true);
            expect(shouldHideLimitedNavItem('/download-hub', true)).toBe(true);
        });

        it('returns true for restricted item names like Licenses', () => {
            expect(shouldHideLimitedNavItem('/some-path', true, 'Licenses')).toBe(true);
        });

        it('returns false for allowed paths and items', () => {
            expect(shouldHideLimitedNavItem('/dashboard', true, 'Dashboard')).toBe(false);
            expect(shouldHideNavItemForEvalOnlyUser('/dashboard', true)).toBe(false);
        });
    });
});

