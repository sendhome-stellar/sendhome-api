import { Module } from '@nestjs/common';
import { AnchorController } from './anchor.controller';
import { ANCHOR_CLIENT, AnchorService } from './anchor.service';
import { SdfTestAnchorClient } from './sdf-test-anchor.client';

@Module({
  controllers: [AnchorController],
  providers: [
    {
      provide: ANCHOR_CLIENT,
      useClass: SdfTestAnchorClient,
    },
    AnchorService,
  ],
  exports: [ANCHOR_CLIENT, AnchorService],
})
export class AnchorModule {}
