/**
 * Returns the original filename unless it conflicts with an existing file.
 * If there is a conflict, it appends a short UUID using the dash format.
 */
export function ensureUniqueFilename(filename: string, existingfilenames: string[] = []): string {
    const lowerExisting = existingfilenames.map(f => f.toLowerCase());
    const lowerFilename = filename.toLowerCase();

    // If no collision and not empty, return original
    if (!lowerExisting.includes(lowerFilename)) {
        return filename;
    }

    // Handle collision
    const lastDotIndex = filename.lastIndexOf('.');
    const name = lastDotIndex !== -1 ? filename.slice(0, lastDotIndex) : filename;
    const ext = lastDotIndex !== -1 ? filename.slice(lastDotIndex) : '';

    let counter = 1;
    let newFilename = `${name}-${counter}${ext}`;
    while (lowerExisting.includes(newFilename.toLowerCase())) {
        counter++;
        newFilename = `${name}-${counter}${ext}`;
    }
    return newFilename;
}

/**
 * Consistently slugs a filename for URL safety if needed.
 */
export function slugifyFilename(filename: string): string {
    const lastDotIndex = filename.lastIndexOf('.');
    const name = lastDotIndex !== -1 ? filename.slice(0, lastDotIndex) : filename;
    const ext = lastDotIndex !== -1 ? filename.slice(lastDotIndex) : '';

    const cleanName = name
        .replace(/[^a-zA-Z0-9]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');

    return `${cleanName}${ext}`;
}

export function getS3Key(url: string | undefined): string {
    if (!url) return '';
    try {
        // 1. If it is a proxy URL containing 'objectKey=' query parameter
        if (url.includes('objectKey=')) {
            const queryStart = url.indexOf('objectKey=');
            if (queryStart !== -1) {
                const afterKey = url.slice(queryStart + 10);
                const queryEnd = afterKey.indexOf('&');
                const encodedKey = queryEnd !== -1 ? afterKey.slice(0, queryEnd) : afterKey;
                const key = decodeURIComponent(encodedKey);
                // Remove leading slash if any
                return key.replace(/^\//, '');
            }
        }

        // 2. If it is a direct S3 URL
        if (url.includes('s3.amazonaws.com') || url.includes('s3.us-west-2.amazonaws.com')) {
            const parsed = new URL(url);
            return parsed.pathname.substring(1); // Remove leading slash
        }

        // 3. Fallback to extracting attachments/ticketKey/uuid/filename from path
        const path = url.split('?')[0];
        const match = path.match(/(?:attachments\/)?(?:temp|[a-zA-Z0-9]+-\d+)\/[^\/]+\/[^\/]+$/);
        if (match) return match[0];

        // 4. Default fallback: return path without query params
        return path;
    } catch (e) {
        return url || '';
    }
}

/**
 * Checks if a file is a HEIC or HEIF image.
 */
export function isHeicFile(file: File): boolean {
    const name = file.name?.toLowerCase() || '';
    const type = file.type?.toLowerCase() || '';
    return name.endsWith('.heic') || name.endsWith('.heif') || type === 'image/heic' || type === 'image/heif';
}

/**
 * Converts a HEIC/HEIF file to JPEG client-side using heic2any.
 */
export async function convertHeicToJpeg(file: File): Promise<File> {
    const MAX_HEIC_SIZE_MB = 30;
    const MAX_HEIC_SIZE_BYTES = MAX_HEIC_SIZE_MB * 1024 * 1024;

    if (file.size > MAX_HEIC_SIZE_BYTES) {
        console.warn(`[HEIC Telemetry] File ${file.name} is too large (${(file.size / (1024 * 1024)).toFixed(2)} MB). Skipping conversion.`);
        return file;
    }

    try {
        // @ts-ignore
        const heic2anyModule = await import('heic2any');
        const heic2any = heic2anyModule.default || heic2anyModule;
        const convertedBlob = await heic2any({
            blob: file,
            toType: 'image/jpeg',
            quality: 0.8
        });
        const blob = Array.isArray(convertedBlob) ? convertedBlob[0] : convertedBlob;
        const newName = file.name.replace(/\.heic$/i, '.jpg').replace(/\.heif$/i, '.jpg');
        return new File([blob], newName, { type: 'image/jpeg' });
    } catch (error) {
        console.error('[HEIC Telemetry] Client-side HEIC-to-JPEG conversion failed. Falling back to uploading original file.', error);
        return file;
    }
}

/**
 * Normalizes an array of files by converting any HEIC/HEIF files to JPEG
 * with error fallback handling. Files are processed sequentially to prevent RAM
 * spikes when uploading large batches of images.
 */
export async function normalizeFilesForUpload(files: File[]): Promise<File[]> {
    if (!files || files.length === 0) return [];
    const processed: File[] = [];
    for (const file of files) {
        try {
            if (isHeicFile(file)) {
                const converted = await convertHeicToJpeg(file);
                processed.push(converted);
            } else {
                processed.push(file);
            }
        } catch (err) {
            console.error('[fileUtils] HEIC conversion failed, using fallback:', err);
            processed.push(file);
        }
    }
    return processed;
}

