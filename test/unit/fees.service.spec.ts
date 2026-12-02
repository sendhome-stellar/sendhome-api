import { describe, expect, it } from 'vitest';
import { FeesService } from '../../src/fees/fees.service';

describe('FeesService', () => {
  const fees = new FeesService();

  it('lists supported remittance corridors', () => {
    const corridors = fees.listCorridors();
    expect(corridors.map((c) => c.corridor)).toContain('US_NG');
    expect(corridors.map((c) => c.corridor)).toContain('US_KE');
  });

  it('computes SendHome savings compared to typical bank and MTO fees', () => {
    const result = fees.compare('US_NG', 200);
    expect(result.providers.sendHome.totalFee).toBeLessThan(
      result.providers.typicalMto.totalFee,
    );
    expect(result.providers.typicalMto.totalFee).toBeLessThan(
      result.providers.typicalBank.totalFee,
    );
    expect(result.savingsVsBank).toBeGreaterThan(20);
    expect(result.providers.sendHome.recipientReceives).toBeGreaterThan(
      result.providers.typicalBank.recipientReceives,
    );
  });

  it('rejects invalid amount or unsupported corridor', () => {
    expect(() => fees.compare('US_NG', -10)).toThrow();
    expect(() => fees.compare('XX_YY', 100)).toThrow();
  });
});
