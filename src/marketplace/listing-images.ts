import { UnprocessableEntityException } from '@nestjs/common';

/** Image formats a seller may upload for a listing. */
export const LISTING_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const MAX_LISTING_IMAGES = 5;
export const MAX_LISTING_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * The gateway URL for an IPFS CID. `IPFS_GATEWAY` defaults to the public
 * gateway, so listing responses work without extra configuration.
 */
export function imageGatewayUrl(cid: string): string {
  const gateway = (process.env.IPFS_GATEWAY || 'https://ipfs.io/ipfs').replace(/\/+$/, '');
  return `${gateway}/${cid}`;
}

/** Declared MIME type must match the file's magic bytes. */
export function detectImageMimeType(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/** Throws unless `file` is a jpeg/png/webp image within the size limit. */
export function assertListingImage(file: Express.Multer.File): string {
  if (!file?.buffer) {
    throw new UnprocessableEntityException('No image provided');
  }
  if (file.size > MAX_LISTING_IMAGE_BYTES) {
    throw new UnprocessableEntityException(
      `Image size exceeds the ${MAX_LISTING_IMAGE_BYTES / (1024 * 1024)} MB limit`,
    );
  }
  const detected = detectImageMimeType(file.buffer);
  if (!detected) {
    throw new UnprocessableEntityException('Only JPEG, PNG or WebP images are allowed');
  }
  if (!LISTING_IMAGE_MIME_TYPES.includes(detected as (typeof LISTING_IMAGE_MIME_TYPES)[number])) {
    throw new UnprocessableEntityException('Only JPEG, PNG or WebP images are allowed');
  }
  if (file.mimetype && file.mimetype !== detected) {
    throw new UnprocessableEntityException(
      `Image content does not match its declared type ${file.mimetype}`,
    );
  }
  return detected;
}

/**
 * Removes EXIF/XMP metadata (including GPS coordinates) from a listing photo
 * before it is stored on IPFS. Unknown formats are returned untouched.
 */
export function stripImageMetadata(buffer: Buffer, mimeType: string): Buffer {
  switch (mimeType) {
    case 'image/jpeg':
      return stripJpegMetadata(buffer);
    case 'image/png':
      return stripPngMetadata(buffer);
    case 'image/webp':
      return stripWebpMetadata(buffer);
    default:
      return buffer;
  }
}

function stripJpegMetadata(buffer: Buffer): Buffer {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return buffer;
  }
  const parts: Buffer[] = [buffer.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) {
      // Not a marker: keep the rest as-is rather than corrupting the image.
      break;
    }
    const marker = buffer[offset + 1];
    // Start of scan: everything after is compressed image data.
    if (marker === 0xda) {
      parts.push(buffer.subarray(offset));
      return Buffer.concat(parts);
    }
    // Standalone markers have no length field.
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(buffer.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > buffer.length) {
      break;
    }
    const segment = buffer.subarray(offset, offset + 2 + length);
    const payload = segment.subarray(4);
    const isExif = marker === 0xe1 && payload.subarray(0, 6).toString('latin1') === 'Exif\0\0';
    const isXmp =
      marker === 0xe1 && payload.toString('latin1').startsWith('http://ns.adobe.com/xap/1.0/\0');
    if (!isExif && !isXmp) {
      parts.push(segment);
    }
    offset += 2 + length;
  }
  parts.push(buffer.subarray(offset));
  return Buffer.concat(parts);
}

function stripPngMetadata(buffer: Buffer): Buffer {
  const parts: Buffer[] = [buffer.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('latin1');
    const end = offset + 12 + length;
    if (end > buffer.length) {
      break;
    }
    // eXIf carries the EXIF block, including GPS coordinates.
    const metadataChunk = type === 'eXIf';
    if (!metadataChunk) {
      parts.push(buffer.subarray(offset, end));
    }
    offset = end;
  }
  parts.push(buffer.subarray(offset));
  return Buffer.concat(parts);
}

function stripWebpMetadata(buffer: Buffer): Buffer {
  const parts: Buffer[] = [];
  let offset = 12; // past "RIFF", size and "WEBP"
  while (offset + 8 <= buffer.length) {
    const fourcc = buffer.subarray(offset, offset + 4).toString('latin1');
    const length = buffer.readUInt32LE(offset + 4);
    const end = offset + 8 + length + (length % 2);
    if (end > buffer.length) {
      break;
    }
    if (fourcc !== 'EXIF' && fourcc !== 'XMP ') {
      parts.push(buffer.subarray(offset, end));
    }
    offset = end;
  }
  const body = Buffer.concat(parts);
  const header = Buffer.from(buffer.subarray(0, 12));
  header.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([header, body, buffer.subarray(offset)]);
}
