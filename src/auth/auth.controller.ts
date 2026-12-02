import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthService } from './auth.service';
import {
  type AuthenticatedRequest,
  JwtAuthGuard,
} from './jwt-auth.guard';

const challengeSchema = z.object({
  stellarAddress: z.string().min(56).max(56),
});

const verifySchema = z.object({
  transaction: z.string().min(10),
});

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('challenge')
  @ApiOperation({
    summary: 'Generate a SEP-10 style Stellar challenge transaction XDR',
  })
  async challenge(@Body() body: unknown) {
    const { stellarAddress } = challengeSchema.parse(body);
    return this.authService.createChallenge(stellarAddress);
  }

  @Post('verify')
  @ApiOperation({
    summary: 'Verify a signed challenge transaction XDR and issue a JWT',
  })
  async verify(@Body() body: unknown) {
    const { transaction } = verifySchema.parse(body);
    return this.authService.verifyChallenge(transaction);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Return the authenticated Stellar wallet profile' })
  me(@Req() req: AuthenticatedRequest) {
    return {
      stellarAddress: req.user?.stellarAddress,
    };
  }
}
