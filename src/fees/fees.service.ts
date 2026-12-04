import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import type { AnchorClient } from '../anchor/anchor-client.interface';
import { ANCHOR_CLIENT } from '../anchor/anchor.service';

export interface CorridorBenchmark {
  corridor: string;
  label: string;
  sourceCurrency: string;
  targetCurrency: string;
  fxRate: number;
  bankFeePercent: number;
  bankFlatFee: number;
  bankFxSpreadPercent: number;
  bankSettlementDays: string;
  mtoFeePercent: number;
  mtoFlatFee: number;
  mtoFxSpreadPercent: number;
  mtoSettlementTime: string;
  anchorFeePercent: number;
  stellarNetworkFeeUsd: number;
}

const CORRIDOR_BENCHMARKS: Record<string, CorridorBenchmark> = {
  US_NG: {
    corridor: 'US_NG',
    label: 'United States -> Nigeria (NGN)',
    sourceCurrency: 'USD',
    targetCurrency: 'NGN',
    fxRate: 1580,
    bankFeePercent: 0.045,
    bankFlatFee: 15,
    bankFxSpreadPercent: 0.035,
    bankSettlementDays: '2-5 business days',
    mtoFeePercent: 0.035,
    mtoFlatFee: 4.99,
    mtoFxSpreadPercent: 0.025,
    mtoSettlementTime: '1-2 business days',
    anchorFeePercent: 0.008,
    stellarNetworkFeeUsd: 0.0001,
  },
  UK_NG: {
    corridor: 'UK_NG',
    label: 'United Kingdom -> Nigeria (NGN)',
    sourceCurrency: 'GBP',
    targetCurrency: 'NGN',
    fxRate: 2010,
    bankFeePercent: 0.04,
    bankFlatFee: 12,
    bankFxSpreadPercent: 0.032,
    bankSettlementDays: '2-4 business days',
    mtoFeePercent: 0.03,
    mtoFlatFee: 3.99,
    mtoFxSpreadPercent: 0.022,
    mtoSettlementTime: '1-2 business days',
    anchorFeePercent: 0.008,
    stellarNetworkFeeUsd: 0.0001,
  },
  US_GH: {
    corridor: 'US_GH',
    label: 'United States -> Ghana (GHS)',
    sourceCurrency: 'USD',
    targetCurrency: 'GHS',
    fxRate: 15.6,
    bankFeePercent: 0.048,
    bankFlatFee: 15,
    bankFxSpreadPercent: 0.038,
    bankSettlementDays: '2-5 business days',
    mtoFeePercent: 0.036,
    mtoFlatFee: 4.99,
    mtoFxSpreadPercent: 0.025,
    mtoSettlementTime: '1-2 business days',
    anchorFeePercent: 0.009,
    stellarNetworkFeeUsd: 0.0001,
  },
  US_KE: {
    corridor: 'US_KE',
    label: 'United States -> Kenya (KES)',
    sourceCurrency: 'USD',
    targetCurrency: 'KES',
    fxRate: 129.5,
    bankFeePercent: 0.042,
    bankFlatFee: 14,
    bankFxSpreadPercent: 0.03,
    bankSettlementDays: '2-4 business days',
    mtoFeePercent: 0.032,
    mtoFlatFee: 3.99,
    mtoFxSpreadPercent: 0.02,
    mtoSettlementTime: 'Hours to 1 day',
    anchorFeePercent: 0.0075,
    stellarNetworkFeeUsd: 0.0001,
  },
  UK_KE: {
    corridor: 'UK_KE',
    label: 'United Kingdom -> Kenya (KES)',
    sourceCurrency: 'GBP',
    targetCurrency: 'KES',
    fxRate: 164.5,
    bankFeePercent: 0.04,
    bankFlatFee: 12,
    bankFxSpreadPercent: 0.03,
    bankSettlementDays: '2-4 business days',
    mtoFeePercent: 0.03,
    mtoFlatFee: 3.49,
    mtoFxSpreadPercent: 0.02,
    mtoSettlementTime: 'Hours to 1 day',
    anchorFeePercent: 0.0075,
    stellarNetworkFeeUsd: 0.0001,
  },
};

@Injectable()
export class FeesService {
  constructor(
    @Optional()
    @Inject(ANCHOR_CLIENT)
    private readonly anchor?: AnchorClient,
  ) {}

  listCorridors() {
    return Object.values(CORRIDOR_BENCHMARKS).map((c) => ({
      corridor: c.corridor,
      label: c.label,
      sourceCurrency: c.sourceCurrency,
      targetCurrency: c.targetCurrency,
    }));
  }

  async compare(corridor: string, amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Amount must be a positive number');
    }

    const b = CORRIDOR_BENCHMARKS[corridor];
    if (!b) {
      throw new BadRequestException(
        `Unsupported corridor '${corridor}'. Supported: ${Object.keys(CORRIDOR_BENCHMARKS).join(', ')}`,
      );
    }

    let fxRate = b.fxRate;
    let sendHomeAnchorFee = Number((amount * b.anchorFeePercent).toFixed(4));
    let quoteSource: 'sep38' | 'benchmark' = 'benchmark';

    if (this.anchor) {
      const live = await this.tryFetchSep38Quote(b, amount);
      if (live) {
        fxRate = live.fxRate;
        sendHomeAnchorFee = live.anchorFee;
        quoteSource = 'sep38';
      }
    }

    const bankFeeTotal = Number(
      (
        b.bankFlatFee +
        amount * (b.bankFeePercent + b.bankFxSpreadPercent)
      ).toFixed(2),
    );
    const mtoFeeTotal = Number(
      (
        b.mtoFlatFee +
        amount * (b.mtoFeePercent + b.mtoFxSpreadPercent)
      ).toFixed(2),
    );
    const sendHomeTotalFee = Number(
      (sendHomeAnchorFee + b.stellarNetworkFeeUsd).toFixed(4),
    );

    const recipientReceivesSendHome = Number(
      ((amount - sendHomeTotalFee) * fxRate).toFixed(2),
    );
    const recipientReceivesBank = Number(
      (Math.max(0, amount - bankFeeTotal) * fxRate).toFixed(2),
    );
    const recipientReceivesMto = Number(
      (Math.max(0, amount - mtoFeeTotal) * fxRate).toFixed(2),
    );

    return {
      corridor: b.corridor,
      label: b.label,
      sendAmount: amount,
      sourceCurrency: b.sourceCurrency,
      targetCurrency: b.targetCurrency,
      fxRate,
      quoteSource,
      providers: {
        sendHome: {
          name: 'SendHome (Stellar + Anchor)',
          stellarNetworkFee: b.stellarNetworkFeeUsd,
          anchorFee: sendHomeAnchorFee,
          totalFee: sendHomeTotalFee,
          effectiveFeePercent: Number(
            ((sendHomeTotalFee / amount) * 100).toFixed(2),
          ),
          recipientReceives: recipientReceivesSendHome,
          settlementTime: '~5 seconds on Stellar',
        },
        typicalMto: {
          name: 'Typical MTO',
          totalFee: mtoFeeTotal,
          effectiveFeePercent: Number(
            ((mtoFeeTotal / amount) * 100).toFixed(2),
          ),
          recipientReceives: recipientReceivesMto,
          settlementTime: b.mtoSettlementTime,
        },
        typicalBank: {
          name: 'Typical Bank Wire',
          totalFee: bankFeeTotal,
          effectiveFeePercent: Number(
            ((bankFeeTotal / amount) * 100).toFixed(2),
          ),
          recipientReceives: recipientReceivesBank,
          settlementTime: b.bankSettlementDays,
        },
      },
      savingsVsBank: Number((bankFeeTotal - sendHomeTotalFee).toFixed(2)),
      savingsVsMto: Number((mtoFeeTotal - sendHomeTotalFee).toFixed(2)),
    };
  }

  private async tryFetchSep38Quote(
    b: CorridorBenchmark,
    amount: number,
  ): Promise<{ fxRate: number; anchorFee: number } | null> {
    if (!this.anchor) return null;
    try {
      const quote = await Promise.race([
        this.anchor.getSep38Price({
          sellAsset: `iso4217:${b.sourceCurrency}`,
          buyAsset: `iso4217:${b.targetCurrency}`,
          sellAmount: String(amount),
          context: 'sep24',
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      if (!quote) return null;

      const price = Number(quote.total_price ?? quote.price);
      const feeTotal = Number(quote.fee?.total ?? 0);
      if (!Number.isFinite(price) || price <= 0) return null;

      return {
        fxRate: price,
        anchorFee:
          Number.isFinite(feeTotal) && feeTotal >= 0
            ? Number(feeTotal.toFixed(4))
            : Number((amount * b.anchorFeePercent).toFixed(4)),
      };
    } catch {
      return null;
    }
  }
}
