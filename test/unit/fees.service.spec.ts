import { describe, expect, it, vi } from 'vitest';
import type { AnchorClient } from '../../src/anchor/anchor-client.interface';
import { FeesService } from '../../src/fees/fees.service';

describe('FeesService', () => {
  const fees = new FeesService();

  it('lists supported remittance corridors', () => {
    const corridors = fees.listCorridors();
    expect(corridors.map((c) => c.corridor)).toContain('US_NG');
    expect(corridors.map((c) => c.corridor)).toContain('US_KE');
  });

  it('computes SendHome savings using benchmark fallback when no anchor is injected', async () => {
    const result = await fees.compare('US_NG', 200);
    expect(result.quoteSource).toBe('benchmark');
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

  it('uses live SEP-38 anchor quote when available', async () => {
    const mockAnchor = {
      getSep38Price: vi.fn().mockResolvedValue({
        price: '1600',
        total_price: '1600',
        sell_asset: 'iso4217:USD',
        buy_asset: 'iso4217:NGN',
        sell_amount: '200',
        buy_amount: '319000',
        fee: { total: '1.25', asset: 'iso4217:USD' },
      }),
    } as unknown as AnchorClient;

    const liveFees = new FeesService(mockAnchor);
    const result = await liveFees.compare('US_NG', 200);
    expect(result.quoteSource).toBe('sep38');
    expect(result.fxRate).toBe(1600);
    expect(result.providers.sendHome.anchorFee).toBe(1.25);
  });

  it('rejects invalid amount or unsupported corridor', async () => {
    await expect(fees.compare('US_NG', -10)).rejects.toThrow();
    await expect(fees.compare('XX_YY', 100)).rejects.toThrow();
  });
});
