import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { StellarToml } from '@stellar/stellar-sdk';
import type {
  AnchorClient,
  AnchorCurrency,
  AnchorTomlConfig,
  Sep24InteractiveRequest,
  Sep24InteractiveResponse,
  Sep24TransactionRecord,
  Sep38QuoteRequest,
  Sep38QuoteResponse,
} from './anchor-client.interface';

const TOML_CACHE_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class SdfTestAnchorClient implements AnchorClient {
  readonly domain: string;
  private cachedToml: { config: AnchorTomlConfig; fetchedAt: number } | null =
    null;

  constructor(domain?: string) {
    this.domain = domain ?? process.env.ANCHOR_DOMAIN ?? 'testanchor.stellar.org';
  }

  /**
   * Parses stellar.toml via SEP-1 discovery (never hardcoded).
   */
  async discoverToml(forceRefresh = false): Promise<AnchorTomlConfig> {
    if (
      !forceRefresh &&
      this.cachedToml &&
      Date.now() - this.cachedToml.fetchedAt < TOML_CACHE_TTL_MS
    ) {
      return this.cachedToml.config;
    }

    const toml = await StellarToml.Resolver.resolve(this.domain);
    const webAuthEndpoint = String(toml.WEB_AUTH_ENDPOINT ?? '');
    const transferServerSep24 = String(toml.TRANSFER_SERVER_SEP0024 ?? '');

    if (!webAuthEndpoint || !transferServerSep24) {
      throw new ServiceUnavailableException(
        `Anchor ${this.domain} stellar.toml missing SEP-10 or SEP-24 endpoints`,
      );
    }

    const rawCurrencies = Array.isArray(toml.CURRENCIES) ? toml.CURRENCIES : [];
    const currencies: AnchorCurrency[] = rawCurrencies.map((c) => ({
      code: String((c as Record<string, unknown>).code ?? ''),
      issuer: (c as Record<string, unknown>).issuer
        ? String((c as Record<string, unknown>).issuer)
        : undefined,
      desc: (c as Record<string, unknown>).desc
        ? String((c as Record<string, unknown>).desc)
        : undefined,
    }));

    const config: AnchorTomlConfig = {
      domain: this.domain,
      networkPassphrase: toml.NETWORK_PASSPHRASE
        ? String(toml.NETWORK_PASSPHRASE)
        : undefined,
      signingKey: toml.SIGNING_KEY ? String(toml.SIGNING_KEY) : undefined,
      webAuthEndpoint,
      transferServerSep24,
      anchorQuoteServer: toml.ANCHOR_QUOTE_SERVER
        ? String(toml.ANCHOR_QUOTE_SERVER)
        : undefined,
      kycServer: toml.KYC_SERVER ? String(toml.KYC_SERVER) : undefined,
      currencies,
    };

    this.cachedToml = { config, fetchedAt: Date.now() };
    return config;
  }

  async getSep10Challenge(account: string) {
    const { webAuthEndpoint } = await this.discoverToml();
    const url = new URL(webAuthEndpoint);
    url.searchParams.set('account', account);
    return this.fetchJson<{
      transaction: string;
      network_passphrase?: string;
    }>(url.toString());
  }

  async submitSep10Challenge(signedXdr: string) {
    const { webAuthEndpoint } = await this.discoverToml();
    return this.fetchJson<{ token: string }>(webAuthEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transaction: signedXdr }),
    });
  }

  async getSep24Info(): Promise<Record<string, unknown>> {
    const { transferServerSep24 } = await this.discoverToml();
    return this.fetchJson<Record<string, unknown>>(
      `${transferServerSep24}/info`,
    );
  }

  async getSep38Info(): Promise<Record<string, unknown>> {
    const { anchorQuoteServer } = await this.discoverToml();
    if (!anchorQuoteServer) {
      return { assets: [] };
    }
    return this.fetchJson<Record<string, unknown>>(
      `${anchorQuoteServer}/info`,
    );
  }

  async getSep38Price(params: Sep38QuoteRequest): Promise<Sep38QuoteResponse> {
    const { anchorQuoteServer } = await this.discoverToml();
    if (!anchorQuoteServer) {
      throw new ServiceUnavailableException(
        `Anchor ${this.domain} does not advertise ANCHOR_QUOTE_SERVER`,
      );
    }

    const url = new URL(`${anchorQuoteServer}/price`);
    url.searchParams.set('sell_asset', params.sellAsset);
    url.searchParams.set('buy_asset', params.buyAsset);
    if (params.sellAmount) {
      url.searchParams.set('sell_amount', params.sellAmount);
    }
    if (params.buyAmount) {
      url.searchParams.set('buy_amount', params.buyAmount);
    }
    url.searchParams.set('context', params.context ?? 'sep24');

    return this.fetchJson<Sep38QuoteResponse>(url.toString());
  }

  async startInteractiveDeposit(
    req: Sep24InteractiveRequest,
  ): Promise<Sep24InteractiveResponse> {
    const { transferServerSep24 } = await this.discoverToml();
    return this.fetchJson<Sep24InteractiveResponse>(
      `${transferServerSep24}/transactions/deposit/interactive`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${req.anchorJwt}`,
        },
        body: JSON.stringify({
          asset_code: req.assetCode,
          account: req.account,
          ...(req.amount ? { amount: req.amount } : {}),
        }),
      },
    );
  }

  async startInteractiveWithdrawal(
    req: Sep24InteractiveRequest,
  ): Promise<Sep24InteractiveResponse> {
    const { transferServerSep24 } = await this.discoverToml();
    return this.fetchJson<Sep24InteractiveResponse>(
      `${transferServerSep24}/transactions/withdraw/interactive`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${req.anchorJwt}`,
        },
        body: JSON.stringify({
          asset_code: req.assetCode,
          account: req.account,
          ...(req.amount ? { amount: req.amount } : {}),
        }),
      },
    );
  }

  async getTransaction(
    anchorJwt: string,
    id: string,
  ): Promise<Sep24TransactionRecord> {
    const { transferServerSep24 } = await this.discoverToml();
    const url = new URL(`${transferServerSep24}/transaction`);
    url.searchParams.set('id', id);
    const data = await this.fetchJson<{ transaction: Sep24TransactionRecord }>(
      url.toString(),
      {
        headers: {
          Authorization: `Bearer ${anchorJwt}`,
        },
      },
    );
    return data.transaction;
  }

  private async fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new ServiceUnavailableException(
        `Anchor request failed (${res.status}) for ${url}: ${body}`,
      );
    }
    return (await res.json()) as T;
  }
}
