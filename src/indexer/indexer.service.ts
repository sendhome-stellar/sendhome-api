import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { rpc as SorobanRpc, scValToNative } from '@stellar/stellar-sdk';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

export interface IndexedEventRecord {
  eventId: string;
  contractId: string;
  vaultOnChainId: bigint | null;
  ledger: number;
  txHash: string;
  eventType: string;
  payload: Record<string, unknown>;
  ledgerClosedAt: Date;
}

const MAX_EVENT_PAGES = 10;
const EVENT_PAGE_LIMIT = 100;

@Injectable()
export class IndexerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IndexerService.name);
  private readonly rpcServer: SorobanRpc.Server;
  private readonly contractId: string;
  private pollTimer: NodeJS.Timeout | null = null;
  private isPolling = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {
    const rpcUrl =
      process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org';
    this.rpcServer = new SorobanRpc.Server(rpcUrl);
    this.contractId =
      process.env.VAULT_CONTRACT_ID ??
      'CCOXYGS7J4EGZOOFHLXLPSA55BIJPO2QXDR7RUOZ4WCPED73DB3RLJPV';
  }

  onModuleInit(): void {
    const enabled = (process.env.INDEXER_ENABLED ?? 'true') === 'true';
    const intervalMs = Number(process.env.INDEXER_POLL_INTERVAL_MS ?? 10000);
    if (enabled && intervalMs > 0) {
      this.pollTimer = setInterval(() => {
        void this.pollOnce();
      }, intervalMs);
    }
  }

  onModuleDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async pollOnce(): Promise<{ processed: number; lastLedger: number }> {
    if (this.isPolling) {
      return { processed: 0, lastLedger: 0 };
    }
    this.isPolling = true;
    try {
      const latestLedgerResp = await this.rpcServer.getLatestLedger();
      const latestLedger = latestLedgerResp.sequence;

      let cursorRecord = null;
      try {
        cursorRecord = await this.prisma.indexerCursor.findUnique({
          where: { contractId: this.contractId },
        });
      } catch (err) {
        this.logger.warn(
          `Failed to read indexer cursor from DB: ${String(err)}`,
        );
        return { processed: 0, lastLedger: latestLedger };
      }

      const initialLookback = Number(
        process.env.INDEXER_INITIAL_LOOKBACK_LEDGERS ?? 10000,
      );
      const startLedger = cursorRecord
        ? Math.max(cursorRecord.lastLedger + 1, latestLedger - 5000)
        : Math.max(1, latestLedger - initialLookback);

      if (startLedger > latestLedger) {
        await this.checkClaimableAllowances();
        return {
          processed: 0,
          lastLedger: cursorRecord?.lastLedger ?? latestLedger,
        };
      }

      let processed = 0;
      let highestLedger = cursorRecord?.lastLedger ?? latestLedger;
      let nextCursor: string | undefined = undefined;
      let latestRpcCursor = cursorRecord?.cursor ?? undefined;

      for (let page = 0; page < MAX_EVENT_PAGES; page += 1) {
        const eventsResp = await this.rpcServer.getEvents({
          ...(nextCursor ? { cursor: nextCursor } : { startLedger }),
          filters: [
            {
              type: 'contract',
              contractIds: [this.contractId],
            },
          ],
          limit: EVENT_PAGE_LIMIT,
        });

        for (const ev of eventsResp.events) {
          const parsed = this.parseRpcEvent(ev);
          await this.upsertEventIdempotently(parsed);
          processed += 1;
          if (ev.ledger > highestLedger) {
            highestLedger = ev.ledger;
          }
        }

        latestRpcCursor = eventsResp.cursor;
        if (
          eventsResp.events.length < EVENT_PAGE_LIMIT ||
          !eventsResp.cursor
        ) {
          break;
        }
        nextCursor = eventsResp.cursor;
      }

      const newLastLedger = processed > 0 ? highestLedger : latestLedger;

      await this.prisma.indexerCursor.upsert({
        where: { contractId: this.contractId },
        update: {
          lastLedger: newLastLedger,
          cursor: latestRpcCursor,
        },
        create: {
          contractId: this.contractId,
          lastLedger: newLastLedger,
          cursor: latestRpcCursor,
        },
      });

      await this.checkClaimableAllowances();

      return { processed, lastLedger: newLastLedger };
    } catch (err) {
      this.logger.warn(`Indexer poll skipped: ${String(err)}`);
      return { processed: 0, lastLedger: 0 };
    } finally {
      this.isPolling = false;
    }
  }

  parseRpcEvent(ev: SorobanRpc.Api.EventResponse): IndexedEventRecord {
    const decodedTopics = ev.topic.map((t) => {
      try {
        return scValToNative(t);
      } catch {
        return t.toXDR('base64');
      }
    });
    let decodedValue: unknown = null;
    try {
      decodedValue = scValToNative(ev.value);
    } catch {
      decodedValue = ev.value.toXDR('base64');
    }

    const eventType = String(decodedTopics[0] ?? 'UnknownEvent');
    const maybeVaultId = decodedTopics[1];
    const vaultOnChainId =
      typeof maybeVaultId === 'bigint' || typeof maybeVaultId === 'number'
        ? BigInt(maybeVaultId)
        : null;

    return {
      eventId: ev.id,
      contractId: ev.contractId?.toString() ?? this.contractId,
      vaultOnChainId,
      ledger: ev.ledger,
      txHash: ev.txHash,
      eventType,
      payload: this.normalizeJson({
        topics: decodedTopics,
        data: decodedValue,
      }) as Record<string, unknown>,
      ledgerClosedAt: new Date(ev.ledgerClosedAt),
    };
  }

  async upsertEventIdempotently(record: IndexedEventRecord): Promise<void> {
    const existing = await this.prisma.vaultEvent
      .findUnique({ where: { eventId: record.eventId }, select: { id: true } })
      .catch(() => null);

    await this.prisma.vaultEvent.upsert({
      where: { eventId: record.eventId },
      update: {
        ledger: record.ledger,
        txHash: record.txHash,
        eventType: record.eventType,
        payload: record.payload as Prisma.InputJsonValue,
      },
      create: {
        eventId: record.eventId,
        contractId: record.contractId,
        vaultOnChainId: record.vaultOnChainId,
        ledger: record.ledger,
        txHash: record.txHash,
        eventType: record.eventType,
        payload: record.payload as Prisma.InputJsonValue,
        ledgerClosedAt: record.ledgerClosedAt,
      },
    });

    if (existing) {
      return;
    }

    await this.projectEventToReadModels(record);

    if (this.normalizeEventName(record.eventType) === 'earmark_released') {
      const topics = Array.isArray(record.payload.topics)
        ? record.payload.topics
        : [];
      const data = (record.payload.data ?? {}) as Record<string, unknown>;
      const payee =
        typeof topics[3] === 'string' && topics[3]
          ? topics[3]
          : typeof data.payee === 'string'
            ? data.payee
            : '';
      if (payee) {
        await this.notifications.notify({
          recipientAddress: payee,
          eventType: 'EARMARK_RELEASED',
          title: 'Earmark Released',
          body: `Earmarked funds released to ${payee} in tx ${record.txHash}`,
        });
      }
    }
  }

  async projectEventToReadModels(record: IndexedEventRecord): Promise<void> {
    const eventName = this.normalizeEventName(record.eventType);
    const topics = Array.isArray(record.payload.topics)
      ? record.payload.topics
      : [];
    const data = (record.payload.data ?? {}) as Record<string, unknown>;
    const vaultOnChainId = record.vaultOnChainId;

    if (vaultOnChainId === null) {
      return;
    }

    try {
      switch (eventName) {
        case 'vault_created': {
          const senderAddress = String(topics[2] ?? data.sender ?? '');
          const tokenAddress = String(data.token ?? '');
          const periodSecs = Number(data.period_secs ?? 0);
          const carryOverCapPeriods = Number(data.carry_over_cap_periods ?? 0);
          if (!senderAddress || !tokenAddress || periodSecs <= 0) break;

          await this.prisma.vault.upsert({
            where: { onChainId: vaultOnChainId },
            update: {
              contractId: record.contractId,
              senderAddress,
              tokenAddress,
              periodSecs,
              carryOverCapPeriods,
            },
            create: {
              onChainId: vaultOnChainId,
              contractId: record.contractId,
              senderAddress,
              tokenAddress,
              periodSecs,
              carryOverCapPeriods,
            },
          });
          break;
        }

        case 'deposited':
        case 'remaining_withdrawn': {
          if (data.new_balance === undefined) break;
          await this.prisma.vault.updateMany({
            where: { onChainId: vaultOnChainId },
            data: { balanceStroops: this.toBigInt(data.new_balance) },
          });
          break;
        }

        case 'vault_paused': {
          await this.prisma.vault.updateMany({
            where: { onChainId: vaultOnChainId },
            data: { paused: true },
          });
          break;
        }

        case 'vault_unpaused': {
          await this.prisma.vault.updateMany({
            where: { onChainId: vaultOnChainId },
            data: { paused: false },
          });
          break;
        }

        case 'beneficiary_updated': {
          const vault = await this.prisma.vault.findUnique({
            where: { onChainId: vaultOnChainId },
            select: { id: true },
          });
          if (!vault) break;
          const address = String(topics[2] ?? data.beneficiary ?? '');
          if (!address) break;
          const allowanceStroops = this.toBigInt(data.allowance_per_period);
          await this.prisma.beneficiary.upsert({
            where: { vaultId_address: { vaultId: vault.id, address } },
            update: { allowanceStroops, active: true },
            create: {
              vaultId: vault.id,
              address,
              allowanceStroops,
              lastSettledAt: record.ledgerClosedAt,
              active: true,
            },
          });
          break;
        }

        case 'beneficiary_removed': {
          const vault = await this.prisma.vault.findUnique({
            where: { onChainId: vaultOnChainId },
            select: { id: true },
          });
          if (!vault) break;
          const address = String(topics[2] ?? data.beneficiary ?? '');
          if (!address) break;
          await this.prisma.beneficiary.updateMany({
            where: { vaultId: vault.id, address },
            data: { active: false },
          });
          break;
        }

        case 'allowance_claimed': {
          const vault = await this.prisma.vault.findUnique({
            where: { onChainId: vaultOnChainId },
            select: { id: true, balanceStroops: true },
          });
          if (!vault) break;
          const address = String(topics[2] ?? data.beneficiary ?? '');
          const amount = this.toBigInt(data.amount);
          const remainingAccrued = this.toBigInt(data.remaining_accrued ?? 0);
          if (address) {
            await this.prisma.beneficiary.updateMany({
              where: { vaultId: vault.id, address },
              data: {
                accruedStroops: remainingAccrued,
                totalClaimedStroops: { increment: amount },
                lastSettledAt: record.ledgerClosedAt,
              },
            });
          }
          const nextBalance =
            vault.balanceStroops >= amount
              ? vault.balanceStroops - amount
              : BigInt(0);
          await this.prisma.vault.update({
            where: { id: vault.id },
            data: { balanceStroops: nextBalance },
          });
          break;
        }

        case 'earmark_created': {
          const vault = await this.prisma.vault.findUnique({
            where: { onChainId: vaultOnChainId },
            select: { id: true },
          });
          if (!vault) break;
          const onChainEarmarkId = this.toBigInt(topics[2] ?? data.earmark_id);
          const payeeAddress = String(topics[3] ?? data.payee ?? '');
          const amountStroops = this.toBigInt(data.amount);
          const label = String(data.label ?? 'Earmark');
          const expiresAtSec = Number(data.expires_at ?? 0);
          if (!payeeAddress || onChainEarmarkId <= BigInt(0)) break;

          await this.prisma.earmark.upsert({
            where: {
              vaultId_onChainEarmarkId: {
                vaultId: vault.id,
                onChainEarmarkId,
              },
            },
            update: {
              payeeAddress,
              amountStroops,
              label,
              expiresAt: new Date(expiresAtSec * 1000),
              status: 'ACTIVE',
              txHash: record.txHash,
            },
            create: {
              vaultId: vault.id,
              onChainEarmarkId,
              payeeAddress,
              amountStroops,
              label,
              expiresAt: new Date(expiresAtSec * 1000),
              status: 'ACTIVE',
              txHash: record.txHash,
            },
          });
          await this.prisma.vault.update({
            where: { id: vault.id },
            data: { earmarkedStroops: { increment: amountStroops } },
          });
          break;
        }

        case 'earmark_released': {
          const vault = await this.prisma.vault.findUnique({
            where: { onChainId: vaultOnChainId },
            select: { id: true, balanceStroops: true, earmarkedStroops: true },
          });
          if (!vault) break;
          const onChainEarmarkId = this.toBigInt(topics[2] ?? data.earmark_id);
          const amount = this.toBigInt(data.amount);
          await this.prisma.earmark.updateMany({
            where: { vaultId: vault.id, onChainEarmarkId },
            data: {
              status: 'RELEASED',
              releasedBy: String(data.caller ?? ''),
              txHash: record.txHash,
            },
          });
          await this.prisma.vault.update({
            where: { id: vault.id },
            data: {
              earmarkedStroops:
                vault.earmarkedStroops >= amount
                  ? vault.earmarkedStroops - amount
                  : BigInt(0),
              balanceStroops:
                vault.balanceStroops >= amount
                  ? vault.balanceStroops - amount
                  : BigInt(0),
            },
          });
          break;
        }

        case 'earmark_reclaimed': {
          const vault = await this.prisma.vault.findUnique({
            where: { onChainId: vaultOnChainId },
            select: { id: true, earmarkedStroops: true },
          });
          if (!vault) break;
          const onChainEarmarkId = this.toBigInt(topics[2] ?? data.earmark_id);
          const amount = this.toBigInt(data.amount);
          await this.prisma.earmark.updateMany({
            where: { vaultId: vault.id, onChainEarmarkId },
            data: { status: 'RECLAIMED' },
          });
          await this.prisma.vault.update({
            where: { id: vault.id },
            data: {
              earmarkedStroops:
                vault.earmarkedStroops >= amount
                  ? vault.earmarkedStroops - amount
                  : BigInt(0),
            },
          });
          break;
        }

        default:
          break;
      }
    } catch (err) {
      this.logger.warn(
        `Failed projecting event ${record.eventType} (${record.eventId}): ${String(err)}`,
      );
    }
  }

  async checkClaimableAllowances(): Promise<void> {
    try {
      const candidates = await this.prisma.beneficiary.findMany({
        where: {
          active: true,
          vault: { paused: false },
        },
        include: {
          vault: {
            select: {
              onChainId: true,
              periodSecs: true,
              balanceStroops: true,
              earmarkedStroops: true,
            },
          },
        },
        take: 100,
      });

      const nowMs = Date.now();
      for (const b of candidates) {
        const available = b.vault.balanceStroops - b.vault.earmarkedStroops;
        if (available <= BigInt(0)) continue;

        const nextClaimMs =
          b.lastSettledAt.getTime() + b.vault.periodSecs * 1000;
        if (nextClaimMs > nowMs) continue;

        const alreadyNotified = await this.prisma.notification.findFirst({
          where: {
            recipientAddress: b.address,
            eventType: 'ALLOWANCE_CLAIMABLE',
            createdAt: { gte: b.lastSettledAt },
          },
          select: { id: true },
        });
        if (alreadyNotified) continue;

        await this.notifications.notify({
          recipientAddress: b.address,
          eventType: 'ALLOWANCE_CLAIMABLE',
          title: 'Allowance Ready to Claim',
          body: `Your periodic allowance in Vault #${b.vault.onChainId.toString()} is ready to claim.`,
        });
      }
    } catch (err) {
      this.logger.warn(
        `Claimable allowance check skipped: ${String(err)}`,
      );
    }
  }

  private normalizeEventName(name: string): string {
    return name
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase();
  }

  private toBigInt(val: unknown): bigint {
    if (typeof val === 'bigint') return val;
    if (typeof val === 'number' && Number.isFinite(val)) {
      return BigInt(Math.trunc(val));
    }
    if (typeof val === 'string' && /^-?\d+$/.test(val)) {
      return BigInt(val);
    }
    return BigInt(0);
  }

  private normalizeJson(val: unknown): unknown {
    if (typeof val === 'bigint') return val.toString();
    if (Array.isArray(val)) return val.map((v) => this.normalizeJson(v));
    if (val && typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = this.normalizeJson(v);
      }
      return out;
    }
    return val;
  }
}
