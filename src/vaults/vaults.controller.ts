import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { VaultsService } from './vaults.service';

@ApiTags('Vaults & Events')
@Controller()
export class VaultsController {
  constructor(private readonly vaultsService: VaultsService) {}

  @Get('vaults')
  @ApiOperation({ summary: 'List indexed vaults by sender or beneficiary' })
  listVaults(
    @Query('sender') sender?: string,
    @Query('beneficiary') beneficiary?: string,
  ) {
    return this.vaultsService.listVaults({ sender, beneficiary });
  }

  @Get('vaults/:onChainId')
  @ApiOperation({ summary: 'Get a single vault by its on-chain ID' })
  getVault(@Param('onChainId') onChainId: string) {
    return this.vaultsService.getVault(BigInt(onChainId));
  }

  @Post('vaults/:onChainId/sync')
  @ApiOperation({ summary: 'Trigger an immediate Soroban RPC event sync' })
  syncVault() {
    return this.vaultsService.syncFromChain();
  }

  @Get('vaults/:onChainId/events')
  @ApiOperation({ summary: 'List indexed Soroban events for a vault' })
  getVaultEvents(@Param('onChainId') onChainId: string) {
    return this.vaultsService.getVaultEvents(BigInt(onChainId));
  }

  @Get('events')
  @ApiOperation({ summary: 'List recent global SendHome vault events' })
  listEvents() {
    return this.vaultsService.listGlobalEvents();
  }
}
