import { getSubsystemColor, getSubsystemColorPair } from '@/components/visualConfigurator/subsystemColors';

describe('subsystemColors', () => {
  it('returns subsystem border color by index with wrap around', () => {
    const color0 = getSubsystemColor(0);
    expect(color0).toBe('#dc2626');
    const colorWrapped = getSubsystemColor(13);
    expect(colorWrapped).toBe('#dc2626');
  });

  it('returns subsystem color pair by index with wrap around', () => {
    const pair0 = getSubsystemColorPair(0);
    expect(pair0).toEqual({ bg: '#fca5a5', border: '#dc2626' });
    const pair1 = getSubsystemColorPair(1);
    expect(pair1).toEqual({ bg: '#bbf7d0', border: '#16a34a' });
    const pairWrapped = getSubsystemColorPair(14);
    expect(pairWrapped).toEqual({ bg: '#bbf7d0', border: '#16a34a' });
  });
});

