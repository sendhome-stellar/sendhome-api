import { Module } from '@nestjs/common';
import { IndexerModule } from '../indexer/indexer.module';
import { VaultsController } from './vaults.controller';
import { VaultsService } from './vaults.service';

@Module({
  imports: [IndexerModule],
  controllers: [VaultsController],
  providers: [VaultsService],
})
export class VaultsModule {}
