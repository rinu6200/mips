import { parseFastApiErrorDetail } from '@/utils/parseApiError';

describe('parseFastApiErrorDetail', () => {
    it('returns null for falsy or non-object values', () => {
        expect(parseFastApiErrorDetail(null)).toBeNull();
        expect(parseFastApiErrorDetail(undefined)).toBeNull();
        expect(parseFastApiErrorDetail('')).toBeNull();
        expect(parseFastApiErrorDetail(123)).toBeNull();
        expect(parseFastApiErrorDetail(true)).toBeNull();
    });

    it('returns detail string directly when detail is a string', () => {
        expect(parseFastApiErrorDetail({ detail: 'Item not found' })).toBe('Item not found');
    });

    it('returns msg when detail is an array of pydantic errors', () => {
        const errorObj = {
            detail: [
                { loc: ['body', 'email'], msg: 'field required', type: 'value_error.missing' }
            ]
        };
        expect(parseFastApiErrorDetail(errorObj)).toBe('field required');
    });

    it('returns null when detail is not string or array with msg', () => {
        expect(parseFastApiErrorDetail({ detail: 12345 })).toBeNull();
        expect(parseFastApiErrorDetail({ detail: [] })).toBeNull();
        expect(parseFastApiErrorDetail({ detail: [null] })).toBeNull();
        expect(parseFastApiErrorDetail({ detail: [{ noMsg: 'test' }] })).toBeNull();
        expect(parseFastApiErrorDetail({})).toBeNull();
    });
});

