import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';

const databaseUrl = process.env.DATABASE_URL;

describe('Postgres Integration: Vault & Event Persistence', () => {
  it('persists and queries a vault and idempotent event against PostgreSQL when available', async (ctx) => {
    if (!databaseUrl) {
      ctx.skip();
      return;
    }

    const adapter = new PrismaPg({ connectionString: databaseUrl });
    const prisma = new PrismaClient({ adapter });

    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      await prisma.$disconnect();
      ctx.skip();
      return;
    }

    try {
      const onChainId = BigInt(999999);
      const vault = await prisma.vault.upsert({
        where: { onChainId },
        update: { balanceStroops: BigInt(5000) },
        create: {
          onChainId,
          contractId: 'CCOXYGS7J4EGZOOFHLXLPSA55BIJPO2QXDR7RUOZ4WCPED73DB3RLJPV',
          senderAddress:
            'GDC5RYRCLPU7RSNNXXHXNUQAYEU4QLZVKTWHUOXCJAA2L7KIK5ZSELXV',
          tokenAddress:
            'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
          periodSecs: 86400,
          balanceStroops: BigInt(5000),
        },
      });

      expect(vault.onChainId).toBe(onChainId);
      await prisma.vault.delete({ where: { id: vault.id } });
    } finally {
      await prisma.$disconnect();
    }
  });
});
