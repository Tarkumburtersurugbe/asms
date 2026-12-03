import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationChannel, NotificationStatus } from '@prisma/client';

@Injectable()
export class NotificationsService {
  constructor(private prisma: PrismaService) {}

  async send(data: { userId?: string; farmerId?: string; channel: NotificationChannel; subject: string; body: string }) {
    return this.prisma.notification.create({ data });
  }

  async findAll(query: { userId?: string; farmerId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 50, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.userId) where.userId = query.userId;
    if (query.farmerId) where.farmerId = query.farmerId;
    const [notifications, total] = await Promise.all([
      this.prisma.notification.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' } }),
      this.prisma.notification.count({ where }),
    ]);
    return { notifications, total, page, limit };
  }

  async markSent(id: string) {
    return this.prisma.notification.update({ where: { id }, data: { status: NotificationStatus.SENT, sentAt: new Date() } });
  }
}
