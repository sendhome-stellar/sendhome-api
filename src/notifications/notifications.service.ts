import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type NotificationEvent = 'ALLOWANCE_CLAIMABLE' | 'EARMARK_RELEASED';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async notify(params: {
    recipientAddress: string;
    eventType: NotificationEvent;
    title: string;
    body: string;
  }) {
    this.logger.log(
      `[NOTIFICATION] to=${params.recipientAddress} type=${params.eventType} title="${params.title}" body="${params.body}"`,
    );

    const webhookUrl = process.env.NOTIFICATION_WEBHOOK_URL;
    if (webhookUrl) {
      try {
        await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipientAddress: params.recipientAddress,
            eventType: params.eventType,
            title: params.title,
            body: params.body,
            timestamp: new Date().toISOString(),
          }),
        });
      } catch (err) {
        this.logger.warn(`Notification webhook delivery failed: ${String(err)}`);
      }
    }

    try {
      return await this.prisma.notification.create({
        data: {
          recipientAddress: params.recipientAddress,
          channel: 'LOG',
          eventType: params.eventType,
          title: params.title,
          body: params.body,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to persist notification: ${String(err)}`);
      return {
        id: `dev-${Date.now()}`,
        ...params,
        channel: 'LOG',
        readAt: null,
        createdAt: new Date(),
      };
    }
  }

  async listForRecipient(recipientAddress?: string) {
    try {
      return await this.prisma.notification.findMany({
        where: recipientAddress ? { recipientAddress } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
    } catch (err) {
      this.logger.warn(`Failed to list notifications: ${String(err)}`);
      return [];
    }
  }

  async markAsRead(id: string, recipientAddress?: string) {
    try {
      const existing = await this.prisma.notification.findFirst({
        where: {
          id,
          ...(recipientAddress ? { recipientAddress } : {}),
        },
      });
      if (!existing) {
        throw new NotFoundException(`Notification ${id} not found`);
      }
      return await this.prisma.notification.update({
        where: { id },
        data: { readAt: new Date() },
      });
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      throw new NotFoundException(`Notification ${id} not found`);
    }
  }
}
