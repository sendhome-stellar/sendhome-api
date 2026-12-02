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
    // Log structured email/SMS notification in development
    this.logger.log(
      `[DEV NOTIFICATION] to=${params.recipientAddress} type=${params.eventType} title="${params.title}" body="${params.body}"`,
    );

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
    } catch {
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
    } catch {
      return [];
    }
  }

  async markAsRead(id: string) {
    try {
      return await this.prisma.notification.update({
        where: { id },
        data: { readAt: new Date() },
      });
    } catch {
      throw new NotFoundException(`Notification ${id} not found`);
    }
  }
}
