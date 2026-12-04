import { describe, expect, it, vi } from 'vitest';
import { IndexerService } from '../../src/indexer/indexer.service';
import type { NotificationsService } from '../../src/notifications/notifications.service';
import type { PrismaService } from '../../src/prisma/prisma.service';

describe('IndexerService', () => {
  it('upserts vault events idempotently without duplicating notifications or projections', async () => {
    const findUniqueEventMock = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'evt-1' });
    const upsertEventMock = vi.fn().mockResolvedValue({});
    const findVaultMock = vi.fn().mockResolvedValue({
      id: 'v-1',
      balanceStroops: BigInt(1000),
      earmarkedStroops: BigInt(500),
    });
    const updateManyEarmarkMock = vi.fn().mockResolvedValue({ count: 1 });
    const updateVaultMock = vi.fn().mockResolvedValue({});
    const notifyMock = vi.fn().mockResolvedValue({});

    const prisma = {
      vaultEvent: {
        findUnique: findUniqueEventMock,
        upsert: upsertEventMock,
      },
      vault: {
        findUnique: findVaultMock,
        update: updateVaultMock,
      },
      earmark: {
        updateMany: updateManyEarmarkMock,
      },
    } as unknown as PrismaService;
    const notifications = {
      notify: notifyMock,
    } as unknown as NotificationsService;

    const indexer = new IndexerService(prisma, notifications);

    const payee = 'GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ';
    const record = {
      eventId: '0000123-0001',
      contractId: 'CCOXYGS7J4EGZOOFHLXLPSA55BIJPO2QXDR7RUOZ4WCPED73DB3RLJPV',
      vaultOnChainId: BigInt(1),
      ledger: 123,
      txHash: 'abc123',
      eventType: 'earmark_released',
      payload: {
        topics: ['earmark_released', '1', '1', payee],
        data: { caller: 'GDC5RYRCLPU7RSNNXXHXNUQAYEU4QLZVKTWHUOXCJAA2L7KIK5ZSELXV', amount: '500' },
      },
      ledgerClosedAt: new Date(),
    };

    await indexer.upsertEventIdempotently(record);
    await indexer.upsertEventIdempotently(record);

    expect(upsertEventMock).toHaveBeenCalledTimes(2);
    expect(updateManyEarmarkMock).toHaveBeenCalledTimes(1);
    expect(updateVaultMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock.mock.calls[0]?.[0]).toMatchObject({
      recipientAddress: payee,
      eventType: 'EARMARK_RELEASED',
    });
  });

  it('projects vault_created, beneficiary_updated, deposited, and earmark_created events', async () => {
    const vaultUpsertMock = vi.fn().mockResolvedValue({ id: 'v-1' });
    const vaultUpdateManyMock = vi.fn().mockResolvedValue({ count: 1 });
    const vaultFindUniqueMock = vi.fn().mockResolvedValue({ id: 'v-1' });
    const vaultUpdateMock = vi.fn().mockResolvedValue({});
    const benUpsertMock = vi.fn().mockResolvedValue({});
    const earmarkUpsertMock = vi.fn().mockResolvedValue({});

    const prisma = {
      vaultEvent: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({}),
      },
      vault: {
        upsert: vaultUpsertMock,
        updateMany: vaultUpdateManyMock,
        findUnique: vaultFindUniqueMock,
        update: vaultUpdateMock,
      },
      beneficiary: { upsert: benUpsertMock },
      earmark: { upsert: earmarkUpsertMock },
    } as unknown as PrismaService;
    const notifications = { notify: vi.fn() } as unknown as NotificationsService;

    const indexer = new IndexerService(prisma, notifications);
    const now = new Date();

    await indexer.upsertEventIdempotently({
      eventId: 'e1',
      contractId: 'C123',
      vaultOnChainId: BigInt(1),
      ledger: 10,
      txHash: 'tx1',
      eventType: 'vault_created',
      payload: {
        topics: ['vault_created', '1', 'GSENDER'],
        data: { token: 'CTOKEN', period_secs: '604800', carry_over_cap_periods: '2' },
      },
      ledgerClosedAt: now,
    });
    expect(vaultUpsertMock).toHaveBeenCalledTimes(1);

    await indexer.upsertEventIdempotently({
      eventId: 'e2',
      contractId: 'C123',
      vaultOnChainId: BigInt(1),
      ledger: 11,
      txHash: 'tx2',
      eventType: 'beneficiary_updated',
      payload: {
        topics: ['beneficiary_updated', '1', 'GBEN1'],
        data: { allowance_per_period: '250000000' },
      },
      ledgerClosedAt: now,
    });
    expect(benUpsertMock).toHaveBeenCalledTimes(1);

    await indexer.upsertEventIdempotently({
      eventId: 'e3',
      contractId: 'C123',
      vaultOnChainId: BigInt(1),
      ledger: 12,
      txHash: 'tx3',
      eventType: 'deposited',
      payload: {
        topics: ['deposited', '1', 'GSENDER'],
        data: { amount: '1000000000', new_balance: '1000000000' },
      },
      ledgerClosedAt: now,
    });
    expect(vaultUpdateManyMock).toHaveBeenCalledWith({
      where: { onChainId: BigInt(1) },
      data: { balanceStroops: BigInt(1000000000) },
    });

    await indexer.upsertEventIdempotently({
      eventId: 'e4',
      contractId: 'C123',
      vaultOnChainId: BigInt(1),
      ledger: 13,
      txHash: 'tx4',
      eventType: 'earmark_created',
      payload: {
        topics: ['earmark_created', '1', '1', 'GPAYEE'],
        data: { amount: '200000000', label: 'School', expires_at: '1800000000' },
      },
      ledgerClosedAt: now,
    });
    expect(earmarkUpsertMock).toHaveBeenCalledTimes(1);
    expect(vaultUpdateMock).toHaveBeenCalledWith({
      where: { id: 'v-1' },
      data: { earmarkedStroops: { increment: BigInt(200000000) } },
    });
  });

  it('triggers ALLOWANCE_CLAIMABLE notifications once per settled period', async () => {
    const past = new Date(Date.now() - 100_000);
    const findManyMock = vi.fn().mockResolvedValue([
      {
        address: 'GBEN1',
        lastSettledAt: past,
        vault: {
          onChainId: BigInt(1),
          periodSecs: 60,
          balanceStroops: BigInt(1000),
          earmarkedStroops: BigInt(200),
        },
      },
    ]);
    const findFirstNotifMock = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'notif-1' });
    const notifyMock = vi.fn().mockResolvedValue({});

    const prisma = {
      beneficiary: { findMany: findManyMock },
      notification: { findFirst: findFirstNotifMock },
    } as unknown as PrismaService;
    const notifications = {
      notify: notifyMock,
    } as unknown as NotificationsService;

    const indexer = new IndexerService(prisma, notifications);

    await indexer.checkClaimableAllowances();
    await indexer.checkClaimableAllowances();

    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock.mock.calls[0]?.[0]).toMatchObject({
      recipientAddress: 'GBEN1',
      eventType: 'ALLOWANCE_CLAIMABLE',
    });
  });
});
