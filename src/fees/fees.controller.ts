import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { FeesService } from './fees.service';

@ApiTags('Fees')
@Controller('fees')
export class FeesController {
  constructor(private readonly feesService: FeesService) {}

  @Get('corridors')
  @ApiOperation({ summary: 'List supported remittance corridors' })
  corridors() {
    return this.feesService.listCorridors();
  }

  @Get('compare')
  @ApiOperation({
    summary:
      'Compare SendHome Stellar+Anchor fees against typical bank and MTO fees',
  })
  @ApiQuery({ name: 'corridor', example: 'US_NG' })
  @ApiQuery({ name: 'amount', example: '200' })
  compare(
    @Query('corridor') corridor = 'US_NG',
    @Query('amount') amount = '200',
  ) {
    return this.feesService.compare(corridor, Number(amount));
  }
}
