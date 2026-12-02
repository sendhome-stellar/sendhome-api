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
      } catch {
        return { processed: 0, lastLedger: latestLedger };
      }

      const startLedger = cursorRecord
        ? Math.max(cursorRecord.lastLedger + 1, latestLedger - 5000)
        : Math.max(1, latestLedger - 200);

      if (startLedger > latestLedger) {
        return { processed: 0, lastLedger: cursorRecord?.lastLedger ?? latestLedger };
      }

      const eventsResp = await this.rpcServer.getEvents({
        startLedger,
        filters: [
          {
            type: 'contract',
            contractIds: [this.contractId],
          },
        ],
        limit: 100,
      });

      let processed = 0;
      for (const ev of eventsResp.events) {
        const parsed = this.parseRpcEvent(ev);
        await this.upsertEventIdempotently(parsed);
        processed += 1;
      }

      const newLastLedger =
        eventsResp.events.length > 0
          ? Math.max(...eventsResp.events.map((e) => e.ledger))
          : latestLedger;

      await this.prisma.indexerCursor.upsert({
        where: { contractId: this.contractId },
        update: {
          lastLedger: newLastLedger,
          cursor: eventsResp.cursor,
        },
        create: {
          contractId: this.contractId,
          lastLedger: newLastLedger,
          cursor: eventsResp.cursor,
        },
      });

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

    if (record.eventType === 'earmark_released') {
      const data = (record.payload.data ?? {}) as Record<string, unknown>;
      const payee = typeof data.payee === 'string' ? data.payee : '';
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
