import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AnchorClient,
  Sep24InteractiveRequest,
  Sep24TransactionRecord,
  Sep38QuoteRequest,
} from './anchor-client.interface';

export const ANCHOR_CLIENT = Symbol('ANCHOR_CLIENT');

const TERMINAL_STATUSES = new Set([
  'completed',
  'refunded',
  'expired',
  'error',
  'no_market',
  'too_small',
  'too_large',
]);

@Injectable()
export class AnchorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnchorService.name);
  private pollTimer: NodeJS.Timeout | null = null;
  private readonly activeAnchorTokens = new Map<string, string>();

  constructor(
    @Inject(ANCHOR_CLIENT) private readonly anchor: AnchorClient,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    const intervalMs = Number(process.env.ANCHOR_POLL_INTERVAL_MS ?? 15000);
    if (intervalMs > 0) {
      this.pollTimer = setInterval(() => {
        void this.pollPendingTransactions();
      }, intervalMs);
    }
  }

  onModuleDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async getAnchorInfo() {
    const [toml, sep24, sep38] = await Promise.all([
      this.anchor.discoverToml(),
      this.anchor.getSep24Info().catch(() => ({})),
      this.anchor.getSep38Info().catch(() => ({})),
    ]);
    return { toml, sep24, sep38 };
  }

  async getSep10Challenge(account: string) {
    return this.anchor.getSep10Challenge(account);
  }

  async submitSep10Challenge(signedXdr: string, account?: string) {
    const res = await this.anchor.submitSep10Challenge(signedXdr);
    if (account && res.token) {
      await this.saveAnchorSession(account, res.token);
    }
    return res;
  }

  async getQuote(params: Sep38QuoteRequest) {
    return this.anchor.getSep38Price(params);
  }

  async startInteractiveDeposit(req: Sep24InteractiveRequest) {
    await this.saveAnchorSession(req.account, req.anchorJwt);
    const res = await this.anchor.startInteractiveDeposit(req);
    await this.persistInteractiveStart('DEPOSIT', req, res);
    return res;
  }

  async startInteractiveWithdrawal(req: Sep24InteractiveRequest) {
    await this.saveAnchorSession(req.account, req.anchorJwt);
    const res = await this.anchor.startInteractiveWithdrawal(req);
    await this.persistInteractiveStart('WITHDRAWAL', req, res);
    return res;
  }

  async listTransactions(userAddress?: string) {
    try {
      return await this.prisma.anchorTransaction.findMany({
        where: userAddress ? { userAddress } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
    } catch {
      return [];
    }
  }

  async getTransaction(externalId: string, anchorJwt?: string) {
    let txRecord = null;
    try {
      txRecord = await this.prisma.anchorTransaction.findUnique({
        where: {
          anchorDomain_externalId: {
            anchorDomain: this.anchor.domain,
            externalId,
          },
        },
      });
    } catch {
      txRecord = null;
    }

    const token =
      anchorJwt ??
      (txRecord
        ? await this.getAnchorSessionToken(txRecord.userAddress)
        : undefined);

    if (token) {
      try {
        const live = await this.anchor.getTransaction(token, externalId);
        return await this.upsertLiveTransaction(
          txRecord?.userAddress ?? '',
          live,
        );
      } catch (err) {
        this.logger.warn(`Failed live refresh for anchor tx ${externalId}: ${String(err)}`);
      }
    }

    if (!txRecord) {
      throw new NotFoundException(`Anchor transaction ${externalId} not found`);
    }
    return txRecord;
  }

  async pollPendingTransactions(): Promise<void> {
    let pending: Array<{ externalId: string; userAddress: string }> = [];
    try {
      pending = await this.prisma.anchorTransaction.findMany({
        where: {
          anchorDomain: this.anchor.domain,
          status: { notIn: Array.from(TERMINAL_STATUSES) },
        },
        select: { externalId: true, userAddress: true },
        take: 25,
      });
    } catch (err) {
      this.logger.warn(`Failed querying pending anchor txs: ${String(err)}`);
      return;
    }

    for (const item of pending) {
      const token = await this.getAnchorSessionToken(item.userAddress);
      if (!token) continue;
      try {
        const live = await this.anchor.getTransaction(token, item.externalId);
        await this.upsertLiveTransaction(item.userAddress, live);
      } catch (err) {
        this.logger.warn(
          `Transient anchor polling error for ${item.externalId}: ${String(err)}`,
        );
      }
    }
  }

  private async saveAnchorSession(
    userAddress: string,
    anchorJwt: string,
  ): Promise<void> {
    this.activeAnchorTokens.set(userAddress, anchorJwt);
    try {
      await this.prisma.anchorSession.upsert({
        where: { userAddress },
        update: { anchorDomain: this.anchor.domain, anchorJwt },
        create: {
          userAddress,
          anchorDomain: this.anchor.domain,
          anchorJwt,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed persisting anchor session: ${String(err)}`);
    }
  }

  private async getAnchorSessionToken(
    userAddress: string,
  ): Promise<string | undefined> {
    const cached = this.activeAnchorTokens.get(userAddress);
    if (cached) return cached;
    try {
      const session = await this.prisma.anchorSession.findUnique({
        where: { userAddress },
      });
      if (session?.anchorJwt) {
        this.activeAnchorTokens.set(userAddress, session.anchorJwt);
        return session.anchorJwt;
      }
    } catch (err) {
      this.logger.warn(`Failed reading anchor session: ${String(err)}`);
    }
    return undefined;
  }

  private async persistInteractiveStart(
    kind: 'DEPOSIT' | 'WITHDRAWAL',
    req: Sep24InteractiveRequest,
    res: { id: string; url: string; type: string },
  ) {
    try {
      await this.prisma.anchorTransaction.upsert({
        where: {
          anchorDomain_externalId: {
            anchorDomain: this.anchor.domain,
            externalId: res.id,
          },
        },
        update: {
          status: 'incomplete',
          interactiveUrl: res.url,
          rawPayload: res as unknown as Prisma.InputJsonValue,
        },
        create: {
          userAddress: req.account,
          anchorDomain: this.anchor.domain,
          externalId: res.id,
          kind,
          assetCode: req.assetCode,
          amountIn: req.amount,
          status: 'incomplete',
          interactiveUrl: res.url,
          rawPayload: res as unknown as Prisma.InputJsonValue,
        },
      });
    } catch {
      // Non-fatal if DB is offline in dev
    }
  }

  private async upsertLiveTransaction(
    userAddress: string,
    live: Sep24TransactionRecord,
  ) {
    const kind = live.kind === 'withdrawal' ? 'WITHDRAWAL' : 'DEPOSIT';
    try {
      return await this.prisma.anchorTransaction.upsert({
        where: {
          anchorDomain_externalId: {
            anchorDomain: this.anchor.domain,
            externalId: live.id,
          },
        },
        update: {
          status: live.status,
          amountIn: live.amount_in,
          amountOut: live.amount_out,
          feeAmount: live.amount_fee,
          stellarTxId: live.stellar_transaction_id,
          rawPayload: live as unknown as Prisma.InputJsonValue,
        },
        create: {
          userAddress,
          anchorDomain: this.anchor.domain,
          externalId: live.id,
          kind,
          assetCode: 'USDC',
          amountIn: live.amount_in,
          amountOut: live.amount_out,
          feeAmount: live.amount_fee,
          status: live.status,
          stellarTxId: live.stellar_transaction_id,
          rawPayload: live as unknown as Prisma.InputJsonValue,
        },
      });
    } catch {
      return live;
    }
  }
}
