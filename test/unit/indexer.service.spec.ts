import { describe, expect, it, vi } from 'vitest';
import { IndexerService } from '../../src/indexer/indexer.service';
import type { NotificationsService } from '../../src/notifications/notifications.service';
import type { PrismaService } from '../../src/prisma/prisma.service';

describe('IndexerService', () => {
  it('upserts vault events idempotently and triggers notification on earmark_released', async () => {
    const upsertMock = vi.fn().mockResolvedValue({});
    const notifyMock = vi.fn().mockResolvedValue({});

    const prisma = {
      vaultEvent: { upsert: upsertMock },
    } as unknown as PrismaService;
    const notifications = {
      notify: notifyMock,
    } as unknown as NotificationsService;

    const indexer = new IndexerService(prisma, notifications);

    const record = {
      eventId: '0000123-0001',
      contractId: 'CCOXYGS7J4EGZOOFHLXLPSA55BIJPO2QXDR7RUOZ4WCPED73DB3RLJPV',
      vaultOnChainId: BigInt(1),
      ledger: 123,
      txHash: 'abc123',
      eventType: 'earmark_released',
      payload: {
        topics: ['earmark_released', '1'],
        data: { payee: 'GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ' },
      },
      ledgerClosedAt: new Date(),
    };

    await indexer.upsertEventIdempotently(record);
    await indexer.upsertEventIdempotently(record);

    expect(upsertMock).toHaveBeenCalledTimes(2);
    expect(upsertMock.mock.calls[0]?.[0].where).toEqual({
      eventId: '0000123-0001',
    });
    expect(notifyMock).toHaveBeenCalledTimes(2);
    expect(notifyMock.mock.calls[0]?.[0].eventType).toBe('EARMARK_RELEASED');
  });
});
