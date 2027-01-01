import { describe, expect, it } from 'vitest';
import { parseScaleFrame, ScaleFrameBuffer, weightInUnit } from './scaleProtocol';

describe('scale frame decoding', () => {
  it('reads stable gross and unstable net text without including price columns', () => {
    expect(parseScaleFrame('ST,GS,+001.250kg').reading).toMatchObject({ kilograms: 1.25, stable: true, net: false });
    expect(parseScaleFrame('US,NT, 1250 g').reading).toMatchObject({ kilograms: 1.25, stable: false, net: true });
    expect(parseScaleFrame('ST,GS,1.250 kg 800.00 1000.00').issue).toBe('invalid');
  });
  it('requires explicit plain mode and never infers stability', () => {
    expect(parseScaleFrame('1.250kg').issue).toBe('invalid');
    expect(parseScaleFrame('1.250kg', 'plain-ascii').reading).toMatchObject({ kilograms: 1.25, stable: null });
    expect(parseScaleFrame('1250', 'plain-ascii', 'g', true).reading).toMatchObject({ kilograms: 1.25, stable: null, net: true });
  });
  it('rejects unregistered adapters instead of falling back to a permissive parser', () => {
    expect(parseScaleFrame('ST,GS,1kg', 'vendor-plugin' as never).issue).toBe('invalid');
    expect(parseScaleFrame('ST,GS,1kg', 'toString' as never).issue).toBe('invalid');
  });
  it('respects explicit units and net markers over fallback settings', () => {
    expect(parseScaleFrame('ST,GS,1000 g', 'status-ascii', 'kg', true).reading).toMatchObject({ kilograms: 1, net: false });
    expect(parseScaleFrame('ST,NT,2 lb').reading?.kilograms).toBeCloseTo(0.90718474);
    expect(weightInUnit(1.25, 'g')).toBe(1250);
    expect(weightInUnit(1.25, 'piece')).toBeNull();
  });
  it.each(['OL', 'ST,GS,OVERLOAD', 'UNDERLOAD'])('rejects overload indicators %s', frame => {
    expect(parseScaleFrame(frame).issue).toBe('overload');
  });
  it.each(['ST,US,GS,1kg', 'ST,GS,NT,1kg', 'Total 123.45', 'ST,GS,NaNkg', 'ST,GS,1.2.3kg', 'ST,GS,1kg ignored', 'ST,GS,1e3kg'])('rejects ambiguous output %s', frame => {
    expect(parseScaleFrame(frame).issue).toBe('invalid');
  });
  it('keeps zero and negative measurements visible without changing their sign', () => {
    expect(parseScaleFrame('ST,GS,-0.250kg').reading?.kilograms).toBe(-0.25);
    expect(parseScaleFrame('ST,GS,0.000kg').reading?.kilograms).toBe(0);
    expect(parseScaleFrame('ST,NT,1,250kg').reading?.kilograms).toBe(1.25);
  });
  it('assembles fragmented serial frames and multiple CR/LF or ETX-delimited frames', () => {
    const buffer = new ScaleFrameBuffer();
    expect(buffer.push('ST,GS,+00')).toEqual([]);
    expect(buffer.push('1.250kg\r\nUS,NT,2.0kg\r')).toEqual(['ST,GS,+001.250kg', 'US,NT,2.0kg']);
    expect(buffer.push(String.fromCharCode(2) + 'ST,NT,3kg' + String.fromCharCode(3))).toHaveLength(1);
    expect(buffer.push('\n')).toEqual([]);
  });
  it('bounds unterminated output rather than treating a partial weight as a complete frame', () => {
    const buffer = new ScaleFrameBuffer();
    expect(buffer.push('1'.repeat(5000))).toEqual(['INVALID FRAME TOO LONG']);
    expect(buffer.push('ST,GS,1kg\r')).toEqual([]);
    expect(buffer.push('ST,GS,2kg\r')).toEqual(['ST,GS,2kg']);
  });
  it('rejects oversized complete frames and does not join numbers across corrupt controls', () => {
    const buffer = new ScaleFrameBuffer();
    expect(buffer.push(' '.repeat(5000) + 'ST,GS,1kg\r')).toEqual(['INVALID FRAME TOO LONG']);
    expect(parseScaleFrame('ST,GS,1' + String.fromCharCode(0) + '25kg').issue).toBe('invalid');
  });
});
