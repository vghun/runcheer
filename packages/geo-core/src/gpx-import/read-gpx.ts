import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { messages } from './messages';
import type { GpxImportConfig, GpxIssue } from './types';

export type XmlNode = Record<string, unknown>;

const ARRAY_TAGS = new Set(['trk', 'trkseg', 'trkpt', 'rte', 'rtept', 'wpt']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function asNode(value: unknown): XmlNode | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as XmlNode) : undefined;
}

export function asNodes(value: unknown): XmlNode[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is XmlNode => typeof v === 'object' && v !== null);
}

export function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

const NUMBER_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

export function toNumber(raw: string | undefined): number | undefined {
  if (raw === undefined || !NUMBER_RE.test(raw.trim())) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}


/** Size check, decoding, XML validation and the <gpx> root, shared by the route and the waypoint readers. */
export function readGpxRoot(
  input: string | Uint8Array,
  cfg: Pick<GpxImportConfig, 'maxFileBytes'>,
): { ok: true; gpx: XmlNode } | { ok: false; errors: GpxIssue[] } {
  const bytes = typeof input === 'string' ? utf8ByteLength(input) : input.byteLength;
  if (bytes > cfg.maxFileBytes) {
    return {
      ok: false,
      errors: [
        {
          code: 'FILE_TOO_LARGE',
          message: messages.fileTooLarge(bytes, cfg.maxFileBytes),
          details: { bytes, maxFileBytes: cfg.maxFileBytes },
        },
      ],
    };
  }

  let xml = typeof input === 'string' ? input : new TextDecoder('utf-8').decode(input);
  if (xml.charCodeAt(0) === 0xfeff) xml = xml.slice(1);

  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    return {
      ok: false,
      errors: [
        {
          code: 'INVALID_XML',
          message: messages.invalidXml(validation.err.msg, validation.err.line),
          details: { line: validation.err.line, col: validation.err.col },
        },
      ],
    };
  }

  const gpx = asNode(asNode(parser.parse(xml))?.['gpx']);
  if (!gpx) return { ok: false, errors: [{ code: 'NOT_GPX', message: messages.notGpx() }] };
  return { ok: true, gpx };
}
