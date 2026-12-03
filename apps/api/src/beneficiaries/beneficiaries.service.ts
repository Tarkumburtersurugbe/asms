import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BeneficiariesService {
  constructor(private prisma: PrismaService) {}

  async findAll(query: { programmeId?: string; farmerId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.programmeId) where.programmeId = query.programmeId;
    if (query.farmerId) where.farmerId = query.farmerId;
    const [beneficiaries, total] = await Promise.all([
      this.prisma.beneficiary.findMany({ where, skip, take: limit, orderBy: { approvedAt: 'desc' }, include: { farmer: { select: { id: true, name: true, communityName: true } }, application: { select: { reference: true } }, distributions: { select: { id: true, quantity: true, distributedAt: true, confirmationStatus: true } } } }),
      this.prisma.beneficiary.count({ where }),
    ]);
    return { beneficiaries, total, page, limit };
  }

  async findById(id: string) {
    const b = await this.prisma.beneficiary.findUnique({ where: { id }, include: { farmer: true, application: { include: { programme: true } }, distributions: { include: { subsidyItem: true } } } });
    if (!b) throw new NotFoundException('Beneficiary not found.');
    return b;
  }
}
