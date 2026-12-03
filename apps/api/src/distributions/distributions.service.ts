import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DistributionStatus } from '@prisma/client';

@Injectable()
export class DistributionsService {
  constructor(private prisma: PrismaService) {}

  async createBatch(data: { programmeId: string; name: string; location: string; scheduledAt?: string; createdBy: string }) {
    return this.prisma.distributionBatch.create({
      data: {
        programmeId: data.programmeId,
        name: data.name,
        location: data.location,
        scheduledAt: data.scheduledAt ? new Date(data.scheduledAt) : undefined,
        createdBy: data.createdBy,
      },
    });
  }

  async findAllBatches(query: { programmeId?: string; status?: DistributionStatus; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.programmeId) where.programmeId = query.programmeId;
    if (query.status) where.status = query.status;
    const [batches, total] = await Promise.all([
      this.prisma.distributionBatch.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, include: { programme: { select: { id: true, name: true } }, _count: { select: { records: true } } } }),
      this.prisma.distributionBatch.count({ where }),
    ]);
    return { batches, total, page, limit };
  }

  async findBatchById(id: string) {
    const batch = await this.prisma.distributionBatch.findUnique({ where: { id }, include: { programme: true, records: { include: { beneficiary: { include: { farmer: { select: { id: true, name: true } } } }, subsidyItem: true, officer: { select: { id: true, email: true } } } } } });
    if (!batch) throw new NotFoundException('Distribution batch not found.');
    return batch;
  }

  async completeBatch(id: string) {
    const batch = await this.findBatchById(id);
    if (batch.status === DistributionStatus.COMPLETED) throw new BadRequestException('Batch is already completed.');
    return this.prisma.distributionBatch.update({ where: { id }, data: { status: DistributionStatus.COMPLETED } });
  }

  async createRecord(data: { batchId: string; beneficiaryId: string; subsidyItemId: string; quantity: number; officerId: string; evidenceRefs?: string[]; notes?: string }) {
    const batch = await this.prisma.distributionBatch.findUnique({ where: { id: data.batchId } });
    if (!batch) throw new NotFoundException('Distribution batch not found.');
    if (batch.status === DistributionStatus.COMPLETED || batch.status === DistributionStatus.CANCELLED) {
      throw new BadRequestException('Cannot add records to a completed or cancelled batch.');
    }
    return this.prisma.distributionRecord.create({
      data: {
        batchId: data.batchId,
        beneficiaryId: data.beneficiaryId,
        subsidyItemId: data.subsidyItemId,
        quantity: data.quantity,
        unit: 'unit',
        officerId: data.officerId,
        evidenceRefs: data.evidenceRefs || [],
        notes: data.notes,
      },
    });
  }

  async findAllRecords(query: { batchId?: string; beneficiaryId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.batchId) where.batchId = query.batchId;
    if (query.beneficiaryId) where.beneficiaryId = query.beneficiaryId;
    const [records, total] = await Promise.all([
      this.prisma.distributionRecord.findMany({ where, skip, take: limit, orderBy: { distributedAt: 'desc' } }),
      this.prisma.distributionRecord.count({ where }),
    ]);
    return { records, total, page, limit };
  }
}
