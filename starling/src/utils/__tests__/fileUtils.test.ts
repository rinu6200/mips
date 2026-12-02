import {
    ensureUniqueFilename,
    slugifyFilename,
    getS3Key,
    isHeicFile,
    convertHeicToJpeg,
    normalizeFilesForUpload,
} from '@/utils/fileUtils';

jest.mock('heic2any', () => ({
    __esModule: true,
    default: jest.fn().mockImplementation(({ blob }) => Promise.resolve(blob)),
}));

describe('fileUtils', () => {
    describe('ensureUniqueFilename', () => {
        it('returns original filename if no conflict exists', () => {
            expect(ensureUniqueFilename('test.png', ['other.png'])).toBe('test.png');
            expect(ensureUniqueFilename('test.png', [])).toBe('test.png');
        });

        it('appends incrementing number if filename conflicts', () => {
            expect(ensureUniqueFilename('test.png', ['test.png'])).toBe('test-1.png');
            expect(ensureUniqueFilename('test.png', ['test.png', 'test-1.png'])).toBe('test-2.png');
        });

        it('handles files without extensions', () => {
            expect(ensureUniqueFilename('README', ['readme'])).toBe('README-1');
        });
    });

    describe('slugifyFilename', () => {
        it('cleans special characters from filename while keeping extension', () => {
            expect(slugifyFilename('my file @# name.png')).toBe('my-file-name.png');
            expect(slugifyFilename('---test---.jpg')).toBe('test.jpg');
        });

        it('handles filename without extension', () => {
            expect(slugifyFilename('my file')).toBe('my-file');
        });
    });

    describe('getS3Key', () => {
        it('returns empty string if url is undefined or empty', () => {
            expect(getS3Key(undefined)).toBe('');
            expect(getS3Key('')).toBe('');
        });

        it('extracts objectKey from proxy url with and without additional query params', () => {
            expect(getS3Key('https://api/proxy?objectKey=%2Fpath%2Fto%2Ffile.jpg&other=1')).toBe('path/to/file.jpg');
            expect(getS3Key('https://api/proxy?objectKey=folder%2Fimage.png')).toBe('folder/image.png');
        });

        it('extracts key from direct S3 url', () => {
            expect(getS3Key('https://mybucket.s3.amazonaws.com/uploads/doc.pdf')).toBe('uploads/doc.pdf');
            expect(getS3Key('https://mybucket.s3.us-west-2.amazonaws.com/uploads/doc.pdf')).toBe('uploads/doc.pdf');
        });

        it('extracts matched attachments pattern from relative or standard paths', () => {
            expect(getS3Key('https://myportal.com/attachments/PROJ-123/uuid-1/file.png?token=xyz')).toBe('attachments/PROJ-123/uuid-1/file.png');
            expect(getS3Key('/temp/user-id/upload.png')).toBe('temp/user-id/upload.png');
        });

        it('returns path without query params as fallback', () => {
            expect(getS3Key('https://cdn.example.com/other/path/file.png?query=1')).toBe('https://cdn.example.com/other/path/file.png');
        });

        it('catches URL parse errors and returns original string', () => {
            const badUrl = 'https://api/proxy?objectKey=%E0%A4%A';
            const res = getS3Key(badUrl);
            expect(res).toBe(badUrl);
        });
    });

    describe('isHeicFile', () => {
        it('detects HEIC/HEIF files by filename or MIME type', () => {
            expect(isHeicFile({ name: 'photo.HEIC', type: '' } as File)).toBe(true);
            expect(isHeicFile({ name: 'photo.heif', type: '' } as File)).toBe(true);
            expect(isHeicFile({ name: 'photo.jpg', type: 'image/heic' } as File)).toBe(true);
            expect(isHeicFile({ name: 'photo.jpg', type: 'image/heif' } as File)).toBe(true);
            expect(isHeicFile({ name: 'photo.png', type: 'image/png' } as File)).toBe(false);
            expect(isHeicFile({} as File)).toBe(false);
        });
    });

    describe('convertHeicToJpeg', () => {
        it('skips conversion and logs warning if file size > 30MB', async () => {
            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const bigFile = {
                name: 'huge.heic',
                size: 35 * 1024 * 1024,
                type: 'image/heic',
            } as File;
            const res = await convertHeicToJpeg(bigFile);
            expect(res).toBe(bigFile);
            expect(warnSpy).toHaveBeenCalled();
            warnSpy.mockRestore();
        });

        it('converts HEIC file to JPEG when size is within limit', async () => {
            const file = new File(['mock content'], 'test.heic', { type: 'image/heic' });
            const converted = await convertHeicToJpeg(file);
            expect(converted.name).toBe('test.jpg');
            expect(converted.type).toBe('image/jpeg');
        });

        it('catches conversion error and falls back to original file', async () => {
            const heic2any = require('heic2any').default;
            heic2any.mockRejectedValueOnce(new Error('Conversion failed'));
            const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

            const file = new File(['mock content'], 'corrupt.heif', { type: 'image/heif' });
            const res = await convertHeicToJpeg(file);
            expect(res).toBe(file);
            expect(errorSpy).toHaveBeenCalled();
            errorSpy.mockRestore();
        });
    });

    describe('normalizeFilesForUpload', () => {
        it('returns empty array when files is empty, null, or undefined', async () => {
            expect(await normalizeFilesForUpload([])).toEqual([]);
            expect(await normalizeFilesForUpload(null as any)).toEqual([]);
        });

        it('converts HEIC files and leaves regular files untouched', async () => {
            const regular = new File(['png content'], 'image.png', { type: 'image/png' });
            const heic = new File(['heic content'], 'photo.heic', { type: 'image/heic' });

            const result = await normalizeFilesForUpload([regular, heic]);
            expect(result).toHaveLength(2);
            expect(result[0].name).toBe('image.png');
            expect(result[1].name).toBe('photo.jpg');
        });

        it('handles unexpected exceptions and returns fallback file', async () => {
            const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            const badFile = {
                get name() { throw new Error('Boom'); },
                size: 100,
            } as any;

            const res = await normalizeFilesForUpload([badFile]);
            expect(res).toEqual([badFile]);
            expect(errorSpy).toHaveBeenCalled();
            errorSpy.mockRestore();
        });
    });
});
