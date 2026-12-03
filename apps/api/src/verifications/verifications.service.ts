import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { VerificationStatus } from '@prisma/client';

@Injectable()
export class VerificationsService {
  constructor(private prisma: PrismaService) {}

  async create(farmerId: string, officerId: string, body: { verificationType: string; status: VerificationStatus; notes?: string; evidenceRefs?: string[]; rejectionReason?: string }) {
    const farmer = await this.prisma.farmer.findUnique({ where: { id: farmerId } });
    if (!farmer) throw new NotFoundException('Farmer not found.');
    const verification = await this.prisma.farmerVerification.create({
      data: { farmerId, officerId, verificationType: body.verificationType, status: body.status, notes: body.notes, evidenceRefs: body.evidenceRefs || [], rejectionReason: body.rejectionReason },
    });
    // Update farmer's overall verification status
    await this.prisma.farmer.update({ where: { id: farmerId }, data: { verificationStatus: body.status } });
    return verification;
  }

  async findAll(query: { farmerId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.farmerId) where.farmerId = query.farmerId;
    const [verifications, total] = await Promise.all([
      this.prisma.farmerVerification.findMany({ where, skip, take: limit, orderBy: { verifiedAt: 'desc' }, include: { farmer: { select: { id: true, name: true } }, officer: { select: { id: true, email: true } } } }),
      this.prisma.farmerVerification.count({ where }),
    ]);
    return { verifications, total, page, limit };
  }

  async findById(id: string) {
    const v = await this.prisma.farmerVerification.findUnique({ where: { id }, include: { farmer: { select: { id: true, name: true } }, officer: { select: { id: true, email: true } } } });
    if (!v) throw new NotFoundException('Verification record not found.');
    return v;
  }

  async update(id: string, body: { status?: VerificationStatus; notes?: string; rejectionReason?: string }) {
    const v = await this.findById(id);
    const updated = await this.prisma.farmerVerification.update({ where: { id }, data: body });
    if (body.status) await this.prisma.farmer.update({ where: { id: v.farmerId }, data: { verificationStatus: body.status } });
    return updated;
  }
}
