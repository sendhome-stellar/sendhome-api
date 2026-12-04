import { JwtService } from '@nestjs/jwt';
import { Keypair, Transaction } from '@stellar/stellar-sdk';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../src/auth/auth.service';
import type { PrismaService } from '../../src/prisma/prisma.service';

describe('AuthService (SEP-10 style challenge/verify)', () => {
  const mockPrisma = {
    authChallenge: {
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
    },
    user: { upsert: vi.fn().mockResolvedValue({}) },
  } as unknown as PrismaService;

  const jwtService = new JwtService({
    secret: 'test-jwt-secret-for-unit-tests',
  });

  it('creates a signed challenge and issues a JWT when client signs it', async () => {
    const authService = new AuthService(mockPrisma, jwtService);
    const clientKp = Keypair.random();

    const { transaction, network_passphrase } =
      await authService.createChallenge(clientKp.publicKey());

    const tx = new Transaction(transaction, network_passphrase);
    tx.sign(clientKp);

    const verified = await authService.verifyChallenge(tx.toXDR());
    expect(verified.stellarAddress).toBe(clientKp.publicKey());
    expect(verified.accessToken).toBeTruthy();

    const decoded = await jwtService.verifyAsync<{ stellarAddress: string }>(
      verified.accessToken,
    );
    expect(decoded.stellarAddress).toBe(clientKp.publicKey());
  });

  it('rejects unsigned or tampered challenge transactions', async () => {
    const authService = new AuthService(mockPrisma, jwtService);
    const clientKp = Keypair.random();
    const { transaction } = await authService.createChallenge(
      clientKp.publicKey(),
    );

    await expect(authService.verifyChallenge(transaction)).rejects.toThrow();
  });

  it('rejects replaying the same signed challenge transaction twice', async () => {
    const authService = new AuthService(mockPrisma, jwtService);
    const clientKp = Keypair.random();

    const { transaction, network_passphrase } =
      await authService.createChallenge(clientKp.publicKey());

    const tx = new Transaction(transaction, network_passphrase);
    tx.sign(clientKp);
    const signedXdr = tx.toXDR();

    await authService.verifyChallenge(signedXdr);
    await expect(authService.verifyChallenge(signedXdr)).rejects.toThrow(
      /already used/i,
    );
  });

  it('rejects invalid Stellar public keys', async () => {
    const authService = new AuthService(mockPrisma, jwtService);
    await expect(authService.createChallenge('NOT_A_KEY')).rejects.toThrow();
  });
});
