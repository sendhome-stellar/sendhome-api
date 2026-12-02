import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

async function main(): Promise<void> {
  const connectionString =
    process.env.DATABASE_URL ??
    'postgresql://sendhome:sendhome_dev@localhost:5432/sendhome';
  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  const contractId =
    process.env.VAULT_CONTRACT_ID ??
    'CCOXYGS7J4EGZOOFHLXLPSA55BIJPO2QXDR7RUOZ4WCPED73DB3RLJPV';

  const senderAddress =
    'GDC5RYRCLPU7RSNNXXHXNUQAYEU4QLZVKTWHUOXCJAA2L7KIK5ZSELXV';
  const beneficiaryA =
    'GB4Q2M4Z7M4G6D4K7H6U5W3R2L7X6A3K7V2M4J7S5F6Z7H2D3F4Q5R6';
  const schoolPayee =
    'GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ';

  await prisma.user.upsert({
    where: { stellarAddress: senderAddress },
    update: { displayName: 'Adaeze (Sender)' },
    create: {
      stellarAddress: senderAddress,
      role: 'SENDER',
      displayName: 'Adaeze (Sender)',
      email: 'adaeze@sendhome.example',
    },
  });

  const vault = await prisma.vault.upsert({
    where: { onChainId: BigInt(1) },
    update: {},
    create: {
      onChainId: BigInt(1),
      contractId,
      senderAddress,
      tokenAddress:
        'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
      tokenCode: 'USDC',
      periodSecs: 604800,
      carryOverCapPeriods: 2,
      balanceStroops: BigInt(500_000_0000),
      earmarkedStroops: BigInt(120_000_0000),
      paused: false,
    },
  });

  await prisma.beneficiary.upsert({
    where: {
      vaultId_address: { vaultId: vault.id, address: beneficiaryA },
    },
    update: {},
    create: {
      vaultId: vault.id,
      address: beneficiaryA,
      label: 'Chidi (Household)',
      allowanceStroops: BigInt(50_000_0000),
      accruedStroops: BigInt(50_000_0000),
    },
  });

  await prisma.earmark.upsert({
    where: {
      vaultId_onChainEarmarkId: {
        vaultId: vault.id,
        onChainEarmarkId: BigInt(1),
      },
    },
    update: {},
    create: {
      vaultId: vault.id,
      onChainEarmarkId: BigInt(1),
      payeeAddress: schoolPayee,
      amountStroops: BigInt(120_000_0000),
      label: 'Lagos Secondary School Tuition',
      expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      status: 'ACTIVE',
    },
  });

  await prisma.notification.create({
    data: {
      recipientAddress: beneficiaryA,
      channel: 'LOG',
      eventType: 'ALLOWANCE_CLAIMABLE',
      title: 'Weekly Allowance Ready',
      body: '50 USDC is now claimable from your family vault.',
    },
  });

  await prisma.$disconnect();
  console.log('Seeded SendHome database.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
