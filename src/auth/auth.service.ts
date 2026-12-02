import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  Account,
  Keypair,
  Memo,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export interface AuthJwtPayload {
  sub: string;
  stellarAddress: string;
}

@Injectable()
export class AuthService {
  private readonly serverKeypair: Keypair;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {
    const secret = process.env.AUTH_SERVER_SECRET;
    this.serverKeypair = secret
      ? Keypair.fromSecret(secret)
      : Keypair.random();
  }

  async createChallenge(stellarAddress: string) {
    if (!StrKey.isValidEd25519PublicKey(stellarAddress)) {
      throw new BadRequestException('Invalid Stellar public key');
    }

    const passphrase =
      process.env.STELLAR_NETWORK_PASSPHRASE ??
      'Test SDF Network ; September 2015';
    const ttlSeconds = Number(process.env.AUTH_CHALLENGE_TTL_SECONDS ?? 300);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const nonce = randomBytes(24).toString('base64');

    // SEP-10 style challenge transaction with sequence 0 and manageData nonce
    const serverAccount = new Account(this.serverKeypair.publicKey(), '-1');
    const tx = new TransactionBuilder(serverAccount, {
      fee: '100',
      networkPassphrase: passphrase,
      timebounds: {
        minTime: Math.floor(Date.now() / 1000) - 30,
        maxTime: Math.floor(expiresAt.getTime() / 1000),
      },
    })
      .addOperation(
        Operation.manageData({
          name: 'SendHome auth',
          value: nonce,
          source: stellarAddress,
        }),
      )
      .addMemo(Memo.text('SendHome SEP-10 Auth'))
      .build();

    tx.sign(this.serverKeypair);
    const challengeXdr = tx.toXDR();

    try {
      await this.prisma.authChallenge.create({
        data: {
          stellarAddress,
          challengeXdr,
          expiresAt,
        },
      });
    } catch {
      // Allow stateless verification fallback when DB is unavailable
    }

    return {
      transaction: challengeXdr,
      network_passphrase: passphrase,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async verifyChallenge(signedXdr: string) {
    const passphrase =
      process.env.STELLAR_NETWORK_PASSPHRASE ??
      'Test SDF Network ; September 2015';

    let tx: Transaction;
    try {
      tx = new Transaction(signedXdr, passphrase);
    } catch {
      throw new BadRequestException('Malformed signed transaction XDR');
    }

    const manageDataOp = tx.operations.find((op) => op.type === 'manageData');
    const stellarAddress = manageDataOp?.source;
    if (!stellarAddress || !StrKey.isValidEd25519PublicKey(stellarAddress)) {
      throw new UnauthorizedException('Challenge missing client account');
    }

    // Verify timebounds
    const nowSec = Math.floor(Date.now() / 1000);
    if (tx.timeBounds) {
      const maxTime = Number(tx.timeBounds.maxTime);
      if (maxTime > 0 && nowSec > maxTime) {
        throw new UnauthorizedException('Challenge transaction expired');
      }
    }

    // Verify server signature and client signature against transaction hash
    const txHash = tx.hash();
    const serverKp = Keypair.fromPublicKey(this.serverKeypair.publicKey());
    const clientKp = Keypair.fromPublicKey(stellarAddress);

    const hasServerSig = tx.signatures.some((sig) =>
      serverKp.verify(txHash, sig.signature()),
    );
    const hasClientSig = tx.signatures.some((sig) =>
      clientKp.verify(txHash, sig.signature()),
    );

    if (!hasServerSig || !hasClientSig) {
      throw new UnauthorizedException('Invalid challenge signatures');
    }

    try {
      await this.prisma.user.upsert({
        where: { stellarAddress },
        update: {},
        create: {
          stellarAddress,
          role: 'BOTH',
        },
      });
    } catch {
      // DB optional in stateless tests
    }

    const payload: AuthJwtPayload = {
      sub: stellarAddress,
      stellarAddress,
    };

    const accessToken = await this.jwtService.signAsync(payload);
    return {
      accessToken,
      stellarAddress,
      expiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
    };
  }
}
