export type ScaleUnit = 'kg' | 'g' | 'lb' | 'oz';
export type ScaleProtocol = 'status-ascii' | 'plain-ascii';
export type ScaleReading = {
  kilograms: number;
  unit: ScaleUnit;
  stable: boolean | null;
  net: boolean;
  raw: string;
};
export type ScaleParseResult = { reading: ScaleReading; issue: null } | { reading: null; issue: 'invalid' | 'overload' };

const kilogramsPerUnit: Record<ScaleUnit, number> = { kg: 1, g: 0.001, lb: 0.45359237, oz: 0.028349523125 };

export function weightInUnit(kilograms: number, unit: string): number | null {
  const normalized = unit.trim().toLowerCase();
  const factor = kilogramsPerUnit[normalized as ScaleUnit];
  return factor && Number.isFinite(kilograms) ? kilograms / factor : null;
}

function parseAsciiFrame(raw: string, requireStatus: boolean, defaultUnit: ScaleUnit, defaultNet: boolean): ScaleParseResult {
  if (raw.length > 4096) return { reading: null, issue: 'invalid' };
  const text = raw.trim();
  const frame = (text.startsWith(String.fromCharCode(2)) ? text.slice(1) : text).trim();
  if (/\b(?:OL|OVER|OVERLOAD|UNDERLOAD)\b/i.test(frame)) return { reading: null, issue: 'overload' };
  const match = frame.match(/^((?:(?:ST|US|GS|NT|NET|GROSS|STABLE|UNSTABLE)[,:\s]+)*)([+-]?\s*\d+(?:[.,]\d+)?)\s*(kg|g|lb|oz)?$/i);
  if (!match) return { reading: null, issue: 'invalid' };
  const flags = match[1].toUpperCase().split(/[,:\s]+/).filter(Boolean);
  const stable = flags.includes('ST') || flags.includes('STABLE');
  const unstable = flags.includes('US') || flags.includes('UNSTABLE');
  const net = flags.includes('NT') || flags.includes('NET');
  const gross = flags.includes('GS') || flags.includes('GROSS');
  if ((stable && unstable) || (net && gross) || (requireStatus && !flags.length)) return { reading: null, issue: 'invalid' };
  const unit = (match[3]?.toLowerCase() || defaultUnit) as ScaleUnit;
  const value = Number(match[2].replace(/\s/g, '').replace(',', '.'));
  const kilograms = value * kilogramsPerUnit[unit];
  if (!Number.isFinite(kilograms) || Math.abs(kilograms) > 1_000_000) return { reading: null, issue: 'invalid' };
  return { reading: { kilograms, unit, stable: unstable ? false : stable ? true : null, net: net || (!gross && defaultNet), raw: frame.slice(0, 256) }, issue: null };
}

export const scaleProtocolAdapters = {
  'status-ascii': {
    key: 'status-ascii', label: 'Status text (ST / US, GS / NT)', hardwareTested: false,
    decode: (raw: string, unit: ScaleUnit, net: boolean) => parseAsciiFrame(raw, true, unit, net),
  },
  'plain-ascii': {
    key: 'plain-ascii', label: 'Plain text (cashier confirms stability)', hardwareTested: false,
    decode: (raw: string, unit: ScaleUnit, net: boolean) => parseAsciiFrame(raw, false, unit, net),
  },
} as const;

export function parseScaleFrame(raw: string, protocol: ScaleProtocol = 'status-ascii', defaultUnit: ScaleUnit = 'kg', defaultNet = false): ScaleParseResult {
  const adapter = Object.prototype.hasOwnProperty.call(scaleProtocolAdapters, protocol) ? scaleProtocolAdapters[protocol] : null;
  return adapter ? adapter.decode(raw, defaultUnit, defaultNet) : { reading: null, issue: 'invalid' };
}

export class ScaleFrameBuffer {
  private buffer = '';
  private discarding = false;

  constructor(discardUntilDelimiter = false) {
    this.discarding = discardUntilDelimiter;
  }

  push(chunk: string): string[] {
    const frames: string[] = [];
    for (const character of chunk) {
      if (character === '\r' || character === '\n' || character === String.fromCharCode(3)) {
        if (!this.discarding && this.buffer.trim()) frames.push(this.buffer);
        this.buffer = '';
        this.discarding = false;
      } else if (!this.discarding) {
        this.buffer += character;
        if (this.buffer.length > 4096) {
          frames.push('INVALID FRAME TOO LONG');
          this.buffer = '';
          this.discarding = true;
        }
      }
    }
    return frames;
  }
}
