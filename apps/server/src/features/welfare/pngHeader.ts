import { WELFARE_LIMITS } from '@deeri/shared';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR = Buffer.from('IHDR', 'ascii');
const IHDR_LENGTH = 13;
/** 서명(8) + 청크 길이(4) + 'IHDR'(4) + 너비(4) + 높이(4) */
const HEADER_BYTES = 24;
/** 파일 끝의 IEND 청크: 길이 0 + 'IEND' + CRC */
const TRAILER = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
const BASE64_CHARS_PER_3_BYTES = 4;

export interface PngSize {
  width: number;
  height: number;
}

/** 앞 24바이트만 보고 PNG인지와 크기를 읽는다. 이미지를 풀지 않는다. PNG가 아니면 null. */
export function readPngSize(head: Buffer): PngSize | null {
  if (head.length < HEADER_BYTES) return null;
  if (!head.subarray(0, 8).equals(SIGNATURE)) return null;
  if (head.readUInt32BE(8) !== IHDR_LENGTH || !head.subarray(12, 16).equals(IHDR)) return null;
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

/** base64 전체를 풀기 전에 앞부분만 풀어 크기를 읽는다. */
export function readPngSizeFromBase64(base64: string): PngSize | null {
  const chars = Math.ceil(HEADER_BYTES / 3) * BASE64_CHARS_PER_3_BYTES;
  return readPngSize(Buffer.from(base64.slice(0, chars), 'base64'));
}

/** 캡처로 받아 줄 수 있는 크기인지 (가로·세로·전체 픽셀 수) */
export function isAcceptableCaptureSize({ width, height }: PngSize): boolean {
  return (
    width >= 1 &&
    height >= 1 &&
    width <= WELFARE_LIMITS.captureWidthMax &&
    height <= WELFARE_LIMITS.captureHeightMax &&
    width * height <= WELFARE_LIMITS.capturePixelsMax
  );
}

/** 파일이 IEND 청크로 끝나는지. 잘린 업로드를 걸러 낸다. */
export function endsLikePng(png: Buffer): boolean {
  return png.length > HEADER_BYTES + TRAILER.length && png.subarray(-TRAILER.length).equals(TRAILER);
}
