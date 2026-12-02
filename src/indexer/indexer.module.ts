import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { IndexerService } from './indexer.service';

@Module({
  imports: [NotificationsModule],
  providers: [IndexerService],
  exports: [IndexerService],
})
export class IndexerModule {}
