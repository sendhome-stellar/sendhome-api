import { StellarToml } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SdfTestAnchorClient } from '../../src/anchor/sdf-test-anchor.client';

describe('SdfTestAnchorClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('discovers endpoints dynamically via SEP-1 stellar.toml without hardcoding', async () => {
    const resolveSpy = vi
      .spyOn(StellarToml.Resolver, 'resolve')
      .mockResolvedValue({
        WEB_AUTH_ENDPOINT: 'https://dynamic-anchor.example/auth',
        TRANSFER_SERVER_SEP0024: 'https://dynamic-anchor.example/sep24',
        ANCHOR_QUOTE_SERVER: 'https://dynamic-anchor.example/sep38',
        SIGNING_KEY: 'GCHLHDBOKG2JWMJQBTLSL5XG6NO7ESXI2TAQKZXCXWXB5WI2X6W233PR',
        NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
        CURRENCIES: [{ code: 'USDC', issuer: 'GBBD...' }],
      } as never);

    const client = new SdfTestAnchorClient('dynamic-anchor.example');
    const config = await client.discoverToml();

    expect(resolveSpy).toHaveBeenCalledWith('dynamic-anchor.example');
    expect(config.webAuthEndpoint).toBe('https://dynamic-anchor.example/auth');
    expect(config.transferServerSep24).toBe(
      'https://dynamic-anchor.example/sep24',
    );
    expect(config.anchorQuoteServer).toBe(
      'https://dynamic-anchor.example/sep38',
    );
    expect(config.currencies[0]?.code).toBe('USDC');
  });
});
