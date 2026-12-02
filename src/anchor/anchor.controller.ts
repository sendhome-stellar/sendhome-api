import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AnchorService } from './anchor.service';

const sep10SubmitSchema = z.object({
  transaction: z.string().min(10),
  account: z.string().optional(),
});

const interactiveSchema = z.object({
  anchorJwt: z.string().min(10),
  assetCode: z.string().min(1).default('USDC'),
  account: z.string().min(56).max(56),
  amount: z.string().optional(),
});

@ApiTags('Anchor')
@Controller('anchor')
export class AnchorController {
  constructor(private readonly anchorService: AnchorService) {}

  @Get('info')
  @ApiOperation({
    summary: 'Discover anchor endpoints via SEP-1 stellar.toml + SEP-24/SEP-38 info',
  })
  getInfo() {
    return this.anchorService.getAnchorInfo();
  }

  @Post('auth/challenge')
  @ApiOperation({ summary: 'Request SEP-10 challenge from the configured anchor' })
  getChallenge(@Body() body: { account: string }) {
    const schema = z.object({ account: z.string().min(56).max(56) });
    const { account } = schema.parse(body);
    return this.anchorService.getSep10Challenge(account);
  }

  @Post('auth/token')
  @ApiOperation({ summary: 'Submit signed SEP-10 challenge to obtain anchor JWT' })
  submitChallenge(@Body() body: unknown) {
    const parsed = sep10SubmitSchema.parse(body);
    return this.anchorService.submitSep10Challenge(
      parsed.transaction,
      parsed.account,
    );
  }

  @Get('quote')
  @ApiOperation({ summary: 'Fetch SEP-38 indicative price and fee breakdown' })
  @ApiQuery({ name: 'sellAsset', example: 'iso4217:USD' })
  @ApiQuery({ name: 'buyAsset', example: 'stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5' })
  @ApiQuery({ name: 'sellAmount', example: '100' })
  getQuote(
    @Query('sellAsset') sellAsset: string,
    @Query('buyAsset') buyAsset: string,
    @Query('sellAmount') sellAmount?: string,
    @Query('buyAmount') buyAmount?: string,
  ) {
    return this.anchorService.getQuote({
      sellAsset,
      buyAsset,
      sellAmount,
      buyAmount,
    });
  }

  @Post('deposit/interactive')
  @ApiOperation({ summary: 'Start SEP-24 interactive cash-in deposit' })
  startDeposit(@Body() body: unknown) {
    const parsed = interactiveSchema.parse(body);
    return this.anchorService.startInteractiveDeposit(parsed);
  }

  @Post('withdraw/interactive')
  @ApiOperation({ summary: 'Start SEP-24 interactive cash-out withdrawal' })
  startWithdrawal(@Body() body: unknown) {
    const parsed = interactiveSchema.parse(body);
    return this.anchorService.startInteractiveWithdrawal(parsed);
  }

  @Get('transactions')
  @ApiOperation({ summary: 'List persisted anchor transactions' })
  listTransactions(@Query('account') account?: string) {
    return this.anchorService.listTransactions(account);
  }

  @Get('transactions/:id')
  @ApiOperation({ summary: 'Get and refresh a SEP-24 anchor transaction' })
  getTransaction(
    @Param('id') id: string,
    @Headers('x-anchor-token') anchorJwt?: string,
  ) {
    return this.anchorService.getTransaction(id, anchorJwt);
  }
}
