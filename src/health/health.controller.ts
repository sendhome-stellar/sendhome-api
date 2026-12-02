import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('System')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Check API, database, and Stellar configuration health' })
  async getHealth() {
    let dbStatus: 'up' | 'down' = 'down';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbStatus = 'up';
    } catch {
      dbStatus = 'down';
    }

    return {
      status: 'ok',
      service: 'sendhome-api',
      network: process.env.STELLAR_NETWORK ?? 'testnet',
      contractId:
        process.env.VAULT_CONTRACT_ID ??
        'CCOXYGS7J4EGZOOFHLXLPSA55BIJPO2QXDR7RUOZ4WCPED73DB3RLJPV',
      anchorDomain: process.env.ANCHOR_DOMAIN ?? 'testanchor.stellar.org',
      database: dbStatus,
      timestamp: new Date().toISOString(),
    };
  }
}
