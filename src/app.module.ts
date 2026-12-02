import { Module } from '@nestjs/common';
import { AnchorModule } from './anchor/anchor.module';
import { AuthModule } from './auth/auth.module';
import { FeesModule } from './fees/fees.module';
import { HealthModule } from './health/health.module';
import { IndexerModule } from './indexer/indexer.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.module';
import { VaultsModule } from './vaults/vaults.module';

@Module({
  imports: [
    PrismaModule,
    HealthModule,
    AuthModule,
    AnchorModule,
    FeesModule,
    NotificationsModule,
    IndexerModule,
    VaultsModule,
  ],
})
export class AppModule {}
