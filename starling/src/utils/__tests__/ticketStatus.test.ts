import {
    normalizeTicketStatus,
    isGtcRestrictedStatus,
    isGtcControlledCurrentStatus,
    isTradeComplianceUser,
    isClosedOrResolvedStatus,
    isReopenedStatus,
    getTicketStatusVariant,
    CLOSED_TYPE_STATUSES,
    REOPEN_STATUSES,
    GTC_RESTRICTED_STATUSES,
    GTC_CONTROLLED_CURRENT_STATUSES,
} from '@/utils/ticketStatus';

describe('ticketStatus utility', () => {
    const originalEnv = process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS;

    afterEach(() => {
        process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = originalEnv;
    });

    describe('normalizeTicketStatus', () => {
        it('normalizes status strings', () => {
            expect(normalizeTicketStatus('  In Progress  ')).toBe('in progress');
            expect(normalizeTicketStatus(null)).toBe('');
            expect(normalizeTicketStatus(undefined)).toBe('');
            expect(normalizeTicketStatus('')).toBe('');
        });
    });

    describe('isGtcRestrictedStatus', () => {
        it('identifies GTC restricted statuses', () => {
            GTC_RESTRICTED_STATUSES.forEach((st) => {
                expect(isGtcRestrictedStatus(st)).toBe(true);
                expect(isGtcRestrictedStatus(st.toUpperCase())).toBe(true);
            });
            expect(isGtcRestrictedStatus('open')).toBe(false);
            expect(isGtcRestrictedStatus(null)).toBe(false);
        });
    });

    describe('isGtcControlledCurrentStatus', () => {
        it('identifies GTC controlled statuses', () => {
            GTC_CONTROLLED_CURRENT_STATUSES.forEach((st) => {
                expect(isGtcControlledCurrentStatus(st)).toBe(true);
                expect(isGtcControlledCurrentStatus(` ${st.toUpperCase()} `)).toBe(true);
            });
            expect(isGtcControlledCurrentStatus('in progress')).toBe(false);
            expect(isGtcControlledCurrentStatus(undefined)).toBe(false);
        });
    });

    describe('isTradeComplianceUser', () => {
        it('returns false when email is empty, null or undefined', () => {
            expect(isTradeComplianceUser('')).toBe(false);
            expect(isTradeComplianceUser('  ')).toBe(false);
            expect(isTradeComplianceUser(null)).toBe(false);
            expect(isTradeComplianceUser(undefined)).toBe(false);
        });

        it('returns false when env variable is not set or empty', () => {
            delete process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS;
            expect(isTradeComplianceUser('compliance@mips.com')).toBe(false);

            process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = '';
            expect(isTradeComplianceUser('compliance@mips.com')).toBe(false);
        });

        it('matches compliance users regardless of case and trimming', () => {
            process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = 'admin@mips.com, trade@mips.com ';
            expect(isTradeComplianceUser('trade@mips.com')).toBe(true);
            expect(isTradeComplianceUser(' TRADE@MIPS.COM ')).toBe(true);
            expect(isTradeComplianceUser('other@mips.com')).toBe(false);
        });
    });

    describe('isClosedOrResolvedStatus', () => {
        it('returns true if statusCategory is Done regardless of status value', () => {
            expect(isClosedOrResolvedStatus('arbitrary', 'Done')).toBe(true);
            expect(isClosedOrResolvedStatus('arbitrary', ' done ')).toBe(true);
            expect(isClosedOrResolvedStatus(null, 'DONE')).toBe(true);
        });

        it('returns false if status is null or empty and category is not Done', () => {
            expect(isClosedOrResolvedStatus(null, 'In Progress')).toBe(false);
            expect(isClosedOrResolvedStatus(undefined, undefined)).toBe(false);
            expect(isClosedOrResolvedStatus('', '')).toBe(false);
        });

        it('identifies all closed/resolved statuses', () => {
            CLOSED_TYPE_STATUSES.forEach((st) => {
                expect(isClosedOrResolvedStatus(st)).toBe(true);
                expect(isClosedOrResolvedStatus(st.toUpperCase())).toBe(true);
            });
            expect(isClosedOrResolvedStatus('in progress')).toBe(false);
            expect(isClosedOrResolvedStatus('open')).toBe(false);
        });
    });

    describe('isReopenedStatus', () => {
        it('returns true for all reopen statuses', () => {
            REOPEN_STATUSES.forEach((st) => {
                expect(isReopenedStatus(st)).toBe(true);
                expect(isReopenedStatus(st.toUpperCase())).toBe(true);
            });
            expect(isReopenedStatus('closed')).toBe(false);
            expect(isReopenedStatus(null)).toBe(false);
            expect(isReopenedStatus(undefined)).toBe(false);
        });
    });

    describe('getTicketStatusVariant', () => {
        it('maps statuses to the proper badge variant', () => {
            expect(getTicketStatusVariant('new')).toBe('neutral');
            expect(getTicketStatusVariant('open')).toBe('primary-light');
            expect(getTicketStatusVariant('in progress')).toBe('success-light');
            expect(getTicketStatusVariant('waiting on customer')).toBe('info-light');
            expect(getTicketStatusVariant('waiting for customer')).toBe('info-light');
            expect(getTicketStatusVariant('gtc awaiting information')).toBe('info-light');
            expect(getTicketStatusVariant('waiting on customer ack')).toBe('blue-light');
            expect(getTicketStatusVariant('waiting for customer ack')).toBe('blue-light');
            expect(getTicketStatusVariant('waiting on engineering')).toBe('violet-light');
            expect(getTicketStatusVariant('pending 3p approval')).toBe('amber-light');
            expect(getTicketStatusVariant('pending bu approval')).toBe('amber-light');
            expect(getTicketStatusVariant('pending trade compliance approval')).toBe('amber-light');
            expect(getTicketStatusVariant('resubmitted for review')).toBe('amber-light');
            expect(getTicketStatusVariant('sent back to requestor for rework')).toBe('warning-light');
            expect(getTicketStatusVariant('reopen')).toBe('warning-light');
            expect(getTicketStatusVariant('reopened')).toBe('warning-light');
            expect(getTicketStatusVariant('resolved')).toBe('teal-light');
            expect(getTicketStatusVariant('fixed')).toBe('teal-light');
            expect(getTicketStatusVariant('rejected')).toBe('danger-light');
            expect(getTicketStatusVariant('declined')).toBe('danger-light');
            expect(getTicketStatusVariant('closed')).toBe('neutral');
            expect(getTicketStatusVariant('UNKNOWN_STATUS')).toBe('neutral');
            expect(getTicketStatusVariant(null)).toBe('neutral');
            expect(getTicketStatusVariant(undefined)).toBe('neutral');
        });
    });
});

