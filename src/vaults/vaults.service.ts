import { Injectable, NotFoundException } from '@nestjs/common';
import { IndexerService } from '../indexer/indexer.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class VaultsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly indexer: IndexerService,
  ) {}

  async listVaults(filters: { sender?: string; beneficiary?: string }) {
    try {
      const vaults = await this.prisma.vault.findMany({
        where: {
          ...(filters.sender ? { senderAddress: filters.sender } : {}),
          ...(filters.beneficiary
            ? {
                beneficiaries: {
                  some: { address: filters.beneficiary, active: true },
                },
              }
            : {}),
        },
        include: {
          beneficiaries: true,
          earmarks: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      return vaults.map((v) => this.serializeVault(v));
    } catch {
      return [];
    }
  }

  async getVault(onChainId: bigint) {
    let vault = null;
    try {
      vault = await this.prisma.vault.findUnique({
        where: { onChainId },
        include: { beneficiaries: true, earmarks: true },
      });
    } catch {
      vault = null;
    }

    if (!vault) {
      throw new NotFoundException(`Vault #${onChainId.toString()} not found`);
    }
    return this.serializeVault(vault);
  }

  async syncFromChain() {
    return this.indexer.pollOnce();
  }

  async getVaultEvents(onChainId: bigint) {
    try {
      const events = await this.prisma.vaultEvent.findMany({
        where: { vaultOnChainId: onChainId },
        orderBy: { ledger: 'desc' },
        take: 100,
      });
      return events.map((e) => ({
        ...e,
        vaultOnChainId: e.vaultOnChainId?.toString() ?? null,
      }));
    } catch {
      return [];
    }
  }

  async listGlobalEvents() {
    try {
      const events = await this.prisma.vaultEvent.findMany({
        orderBy: { ledger: 'desc' },
        take: 100,
      });
      return events.map((e) => ({
        ...e,
        vaultOnChainId: e.vaultOnChainId?.toString() ?? null,
      }));
    } catch {
      return [];
    }
  }

  private serializeVault(v: {
    id: string;
    onChainId: bigint;
    contractId: string;
    senderAddress: string;
    tokenAddress: string;
    tokenCode: string;
    periodSecs: number;
    carryOverCapPeriods: number;
    balanceStroops: bigint;
    earmarkedStroops: bigint;
    paused: boolean;
    createdAt: Date;
    updatedAt: Date;
    beneficiaries: Array<{
      id: string;
      address: string;
      label: string | null;
      allowanceStroops: bigint;
      accruedStroops: bigint;
      totalClaimedStroops: bigint;
      lastSettledAt: Date;
      active: boolean;
    }>;
    earmarks: Array<{
      id: string;
      onChainEarmarkId: bigint;
      payeeAddress: string;
      amountStroops: bigint;
      label: string;
      expiresAt: Date;
      status: string;
      releasedBy: string | null;
      txHash: string | null;
    }>;
  }) {
    return {
      ...v,
      onChainId: v.onChainId.toString(),
      balanceStroops: v.balanceStroops.toString(),
      earmarkedStroops: v.earmarkedStroops.toString(),
      beneficiaries: v.beneficiaries.map((b) => ({
        ...b,
        allowanceStroops: b.allowanceStroops.toString(),
        accruedStroops: b.accruedStroops.toString(),
        totalClaimedStroops: b.totalClaimedStroops.toString(),
      })),
      earmarks: v.earmarks.map((e) => ({
        ...e,
        onChainEarmarkId: e.onChainEarmarkId.toString(),
        amountStroops: e.amountStroops.toString(),
      })),
    };
  }
}
