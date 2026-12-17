/**
 * Safety checks on an uploaded .xlsx (a zip archive) BEFORE it reaches the workbook parser (owner Phase 5 §15,
 * DECISIONS P-40). Nothing is extracted to disk: entries are inflated in memory, one at a time, with a hard output
 * cap, so a "zip bomb" cannot exhaust memory — the declared sizes in the archive are not trusted.
 *
 * Refused: not a zip; truncated or inconsistent archives; ZIP64; encrypted entries; unsupported compression;
 * too many entries; total uncompressed size over the limit; any entry inflating beyond its declared size;
 * extreme compression ratios; absolute or parent-directory paths; macro projects (vbaProject.bin).
 */
import { inflateRawSync } from 'node:zlib';

export interface ZipLimits {
  maxBytes: number;
  maxUncompressedBytes: number;
  maxEntries: number;
  /** Refuse an entry whose uncompressed/compressed ratio exceeds this (only checked above 1 MB). */
  maxRatio: number;
}
export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxBytes: 15 * 1024 * 1024,
  maxUncompressedBytes: 150 * 1024 * 1024,
  maxEntries: 3000,
  maxRatio: 400,
};

export class WorkbookRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkbookRejected';
  }
}

export interface ZipReport {
  entries: number;
  uncompressedBytes: number;
  names: string[];
  hasExternalLinks: boolean;
}

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) =>
  (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

export function inspectZip(bytes: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipReport {
  const mb = (n: number) => Math.round(n / 1048576);
  if (bytes.byteLength > limits.maxBytes)
    throw new WorkbookRejected(`The file is larger than the ${mb(limits.maxBytes)} MB limit.`);
  if (bytes.byteLength < 22 || u32(bytes, 0) !== 0x04034b50)
    throw new WorkbookRejected(
      'This is not an .xlsx workbook (Excel 2007 or later). Save it as .xlsx and try again.',
    );
  // End of central directory: last 22 bytes + up to 64 KB comment.
  let eocd = -1;
  for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 22 - 65535); i--)
    if (u32(bytes, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0)
    throw new WorkbookRejected('The workbook is damaged (no zip directory). Re-save it in Excel.');
  const total = u16(bytes, eocd + 10);
  const cdSize = u32(bytes, eocd + 12);
  const cdOff = u32(bytes, eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff)
    throw new WorkbookRejected('Very large (ZIP64) workbooks are not supported.');
  if (total > limits.maxEntries)
    throw new WorkbookRejected('The workbook has too many parts to be an MIS file.');
  if (cdOff + cdSize > eocd) throw new WorkbookRejected('The workbook is damaged (bad zip directory).');
  let p = cdOff;
  let sum = 0;
  const names: string[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < total; n++) {
    if (p + 46 > bytes.byteLength || u32(bytes, p) !== 0x02014b50)
      throw new WorkbookRejected('The workbook is damaged (bad zip entry).');
    const flags = u16(bytes, p + 8);
    const method = u16(bytes, p + 10);
    const csize = u32(bytes, p + 20);
    const usize = u32(bytes, p + 24);
    const nlen = u16(bytes, p + 28),
      xlen = u16(bytes, p + 30),
      clen = u16(bytes, p + 32);
    const local = u32(bytes, p + 42);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (flags & 1)
      throw new WorkbookRejected('Password-protected or encrypted workbooks cannot be imported.');
    if (name.startsWith('/') || name.includes('..') || name.includes('\\'))
      throw new WorkbookRejected('The workbook contains an unsafe file path.');
    if (/(^|\/)vbaProject\.bin$/i.test(name))
      throw new WorkbookRejected(
        'Workbooks with macros cannot be imported. Save a copy as .xlsx (no macros).',
      );
    if (method !== 0 && method !== 8)
      throw new WorkbookRejected('The workbook uses an unsupported compression.');
    if (usize > 1048576 && csize > 0 && usize / csize > limits.maxRatio)
      throw new WorkbookRejected('The workbook is compressed suspiciously well and was refused.');
    sum += usize;
    if (sum > limits.maxUncompressedBytes)
      throw new WorkbookRejected(`The workbook expands to more than ${mb(limits.maxUncompressedBytes)} MB.`);
    // Inflate for real with a cap: declared sizes are not trusted.
    if (local + 30 > bytes.byteLength || u32(bytes, local) !== 0x04034b50)
      throw new WorkbookRejected('The workbook is damaged (bad local header).');
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    if (start + csize > bytes.byteLength) throw new WorkbookRejected('The workbook is damaged (truncated).');
    if (method === 8 && usize > 0) {
      let out: Uint8Array;
      try {
        out = inflateRawSync(bytes.subarray(start, start + csize), { maxOutputLength: usize + 1 });
      } catch {
        throw new WorkbookRejected('The workbook is damaged or expands beyond its declared size.');
      }
      if (out.byteLength !== usize) throw new WorkbookRejected('The workbook is damaged (size mismatch).');
    } else if (method === 0 && csize !== usize)
      throw new WorkbookRejected('The workbook is damaged (size mismatch).');
    names.push(name);
  }
  return {
    entries: total,
    uncompressedBytes: sum,
    names,
    hasExternalLinks: names.some((x) => /^xl\/externalLinks\//i.test(x)),
  };
}
