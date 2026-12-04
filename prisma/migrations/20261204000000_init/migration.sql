-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SENDER', 'BENEFICIARY', 'BOTH');

-- CreateEnum
CREATE TYPE "EarmarkStatus" AS ENUM ('ACTIVE', 'RELEASED', 'RECLAIMED');

-- CreateEnum
CREATE TYPE "AnchorTxKind" AS ENUM ('DEPOSIT', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('LOG', 'EMAIL', 'SMS');

-- CreateEnum
CREATE TYPE "NotificationEventType" AS ENUM ('ALLOWANCE_CLAIMABLE', 'EARMARK_RELEASED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "stellarAddress" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'BOTH',
    "displayName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthChallenge" (
    "id" TEXT NOT NULL,
    "stellarAddress" TEXT NOT NULL,
    "challengeXdr" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vault" (
    "id" TEXT NOT NULL,
    "onChainId" BIGINT NOT NULL,
    "contractId" TEXT NOT NULL,
    "senderAddress" TEXT NOT NULL,
    "tokenAddress" TEXT NOT NULL,
    "tokenCode" TEXT NOT NULL DEFAULT 'USDC',
    "periodSecs" INTEGER NOT NULL,
    "carryOverCapPeriods" INTEGER NOT NULL DEFAULT 0,
    "balanceStroops" BIGINT NOT NULL DEFAULT 0,
    "earmarkedStroops" BIGINT NOT NULL DEFAULT 0,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vault_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Beneficiary" (
    "id" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "label" TEXT,
    "allowanceStroops" BIGINT NOT NULL,
    "accruedStroops" BIGINT NOT NULL DEFAULT 0,
    "totalClaimedStroops" BIGINT NOT NULL DEFAULT 0,
    "lastSettledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Beneficiary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Earmark" (
    "id" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "onChainEarmarkId" BIGINT NOT NULL,
    "payeeAddress" TEXT NOT NULL,
    "amountStroops" BIGINT NOT NULL,
    "label" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "EarmarkStatus" NOT NULL DEFAULT 'ACTIVE',
    "releasedBy" TEXT,
    "txHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Earmark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnchorTransaction" (
    "id" TEXT NOT NULL,
    "userAddress" TEXT NOT NULL,
    "anchorDomain" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "kind" "AnchorTxKind" NOT NULL,
    "assetCode" TEXT NOT NULL,
    "amountIn" TEXT,
    "amountOut" TEXT,
    "feeAmount" TEXT,
    "status" TEXT NOT NULL,
    "interactiveUrl" TEXT,
    "stellarTxId" TEXT,
    "rawPayload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnchorTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VaultEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "vaultOnChainId" BIGINT,
    "ledger" INTEGER NOT NULL,
    "txHash" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "ledgerClosedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VaultEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndexerCursor" (
    "contractId" TEXT NOT NULL,
    "lastLedger" INTEGER NOT NULL,
    "cursor" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndexerCursor_pkey" PRIMARY KEY ("contractId")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "recipientAddress" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'LOG',
    "eventType" "NotificationEventType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnchorSession" (
    "userAddress" TEXT NOT NULL,
    "anchorDomain" TEXT NOT NULL,
    "anchorJwt" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnchorSession_pkey" PRIMARY KEY ("userAddress")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_stellarAddress_key" ON "User"("stellarAddress");

-- CreateIndex
CREATE INDEX "AuthChallenge_stellarAddress_idx" ON "AuthChallenge"("stellarAddress");

-- CreateIndex
CREATE UNIQUE INDEX "Vault_onChainId_key" ON "Vault"("onChainId");

-- CreateIndex
CREATE INDEX "Vault_senderAddress_idx" ON "Vault"("senderAddress");

-- CreateIndex
CREATE INDEX "Beneficiary_address_idx" ON "Beneficiary"("address");

-- CreateIndex
CREATE UNIQUE INDEX "Beneficiary_vaultId_address_key" ON "Beneficiary"("vaultId", "address");

-- CreateIndex
CREATE INDEX "Earmark_payeeAddress_idx" ON "Earmark"("payeeAddress");

-- CreateIndex
CREATE UNIQUE INDEX "Earmark_vaultId_onChainEarmarkId_key" ON "Earmark"("vaultId", "onChainEarmarkId");

-- CreateIndex
CREATE INDEX "AnchorTransaction_userAddress_idx" ON "AnchorTransaction"("userAddress");

-- CreateIndex
CREATE INDEX "AnchorTransaction_status_idx" ON "AnchorTransaction"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AnchorTransaction_anchorDomain_externalId_key" ON "AnchorTransaction"("anchorDomain", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "VaultEvent_eventId_key" ON "VaultEvent"("eventId");

-- CreateIndex
CREATE INDEX "VaultEvent_contractId_ledger_idx" ON "VaultEvent"("contractId", "ledger");

-- CreateIndex
CREATE INDEX "VaultEvent_vaultOnChainId_idx" ON "VaultEvent"("vaultOnChainId");

-- CreateIndex
CREATE INDEX "Notification_recipientAddress_idx" ON "Notification"("recipientAddress");

-- AddForeignKey
ALTER TABLE "Beneficiary" ADD CONSTRAINT "Beneficiary_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "Vault"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Earmark" ADD CONSTRAINT "Earmark_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "Vault"("id") ON DELETE CASCADE ON UPDATE CASCADE;

