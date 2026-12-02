export interface AnchorCurrency {
  code: string;
  issuer?: string;
  desc?: string;
}

export interface AnchorTomlConfig {
  domain: string;
  networkPassphrase?: string;
  signingKey?: string;
  webAuthEndpoint: string;
  transferServerSep24: string;
  anchorQuoteServer?: string;
  kycServer?: string;
  currencies: AnchorCurrency[];
}

export interface Sep38QuoteRequest {
  sellAsset: string;
  buyAsset: string;
  sellAmount?: string;
  buyAmount?: string;
  context?: 'sep24' | 'sep6' | 'sep31';
}

export interface Sep38QuoteResponse {
  id?: string;
  price: string;
  total_price?: string;
  sell_asset: string;
  buy_asset: string;
  sell_amount: string;
  buy_amount: string;
  fee: {
    total: string;
    asset: string;
  };
  expires_at?: string;
}

export interface Sep24InteractiveRequest {
  anchorJwt: string;
  assetCode: string;
  account: string;
  amount?: string;
}

export interface Sep24InteractiveResponse {
  type: string;
  url: string;
  id: string;
}

export interface Sep24TransactionRecord {
  id: string;
  kind: 'deposit' | 'withdrawal';
  status: string;
  amount_in?: string;
  amount_out?: string;
  amount_fee?: string;
  stellar_transaction_id?: string;
  more_info_url?: string;
  [key: string]: unknown;
}

/**
 * Pluggable Anchor interface so real local-currency anchors (e.g., NGN, GHS, KES)
 * can be swapped in without changing controller or persistence logic.
 */
export interface AnchorClient {
  readonly domain: string;
  discoverToml(forceRefresh?: boolean): Promise<AnchorTomlConfig>;
  getSep10Challenge(account: string): Promise<{
    transaction: string;
    network_passphrase?: string;
  }>;
  submitSep10Challenge(signedXdr: string): Promise<{ token: string }>;
  getSep24Info(): Promise<Record<string, unknown>>;
  getSep38Info(): Promise<Record<string, unknown>>;
  getSep38Price(params: Sep38QuoteRequest): Promise<Sep38QuoteResponse>;
  startInteractiveDeposit(
    req: Sep24InteractiveRequest,
  ): Promise<Sep24InteractiveResponse>;
  startInteractiveWithdrawal(
    req: Sep24InteractiveRequest,
  ): Promise<Sep24InteractiveResponse>;
  getTransaction(
    anchorJwt: string,
    id: string,
  ): Promise<Sep24TransactionRecord>;
}
