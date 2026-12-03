import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ApplicationStatus, ProgrammeStatus } from '@prisma/client';

@Injectable()
export class ApplicationsService {
  constructor(private prisma: PrismaService) {}

  private async generateReference(): Promise<string> {
    const year = new Date().getFullYear();
    const count = await this.prisma.application.count({ where: { reference: { startsWith: `APP-${year}-` } } });
    return `APP-${year}-${String(count + 1).padStart(4, '0')}`;
  }

  async submit(farmerId: string, programmeId: string, notes?: string) {
    const programme = await this.prisma.programme.findUnique({ where: { id: programmeId } });
    if (!programme) throw new NotFoundException('Programme not found.');
    if (programme.status !== ProgrammeStatus.ACTIVE && programme.status !== ProgrammeStatus.PUBLISHED) {
      throw new BadRequestException('Programme is not currently accepting applications.');
    }
    const existing = await this.prisma.application.findFirst({
      where: { farmerId, programmeId, status: { notIn: [ApplicationStatus.WITHDRAWN, ApplicationStatus.REJECTED] } },
    });
    if (existing) throw new ConflictException('You already have an active application for this programme.');

    const reference = await this.generateReference();
    const application = await this.prisma.application.create({
      data: { reference, farmerId, programmeId, status: ApplicationStatus.SUBMITTED, notes, submittedAt: new Date() },
    });
    await this.prisma.applicationStatusHistory.create({
      data: { applicationId: application.id, toStatus: ApplicationStatus.SUBMITTED, changedBy: farmerId, reason: 'Application submitted' },
    });
    return application;
  }

  async findAll(query: { farmerId?: string; programmeId?: string; status?: ApplicationStatus; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.farmerId) where.farmerId = query.farmerId;
    if (query.programmeId) where.programmeId = query.programmeId;
    if (query.status) where.status = query.status;
    const [applications, total] = await Promise.all([
      this.prisma.application.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, include: { farmer: { select: { id: true, name: true } }, programme: { select: { id: true, name: true, category: true } }, reviews: { select: { id: true, recommendation: true, reviewedAt: true } }, decision: true } }),
      this.prisma.application.count({ where }),
    ]);
    return { applications, total, page, limit };
  }

  async findById(id: string) {
    const a = await this.prisma.application.findUnique({
      where: { id },
      include: { farmer: { select: { id: true, name: true, verificationStatus: true } }, programme: true, reviews: { include: { reviewer: { select: { id: true, email: true } } } }, decision: { include: { decider: { select: { id: true, email: true } } } }, statusHistory: true, beneficiary: true },
    });
    if (!a) throw new NotFoundException('Application not found.');
    return a;
  }

  async createReview(applicationId: string, reviewerId: string, recommendation: string, notes?: string) {
    const application = await this.findById(applicationId);
    if (application.status === ApplicationStatus.APPROVED || application.status === ApplicationStatus.REJECTED) {
      throw new BadRequestException('Application has already been decided.');
    }
    const review = await this.prisma.applicationReview.create({ data: { applicationId, reviewerId, recommendation, notes } });
    if (recommendation === 'APPROVE') {
      await this.prisma.application.update({ where: { id: applicationId }, data: { status: ApplicationStatus.RECOMMENDED } });
      await this.prisma.applicationStatusHistory.create({ data: { applicationId, fromStatus: application.status, toStatus: ApplicationStatus.RECOMMENDED, changedBy: reviewerId, reason: 'Officer recommendation' } });
    }
    return review;
  }

  async createDecision(applicationId: string, deciderId: string, decision: 'APPROVED' | 'REJECTED', reason?: string) {
    const application = await this.findById(applicationId);
    if (application.status === ApplicationStatus.APPROVED || application.status === ApplicationStatus.REJECTED) {
      throw new BadRequestException('Application has already been decided.');
    }
    const status = decision === 'APPROVED' ? ApplicationStatus.APPROVED : ApplicationStatus.REJECTED;

    const result = await this.prisma.$transaction(async (tx) => {
      const dec = await tx.applicationDecision.create({ data: { applicationId, deciderId, decision: status, reason } });
      await tx.application.update({ where: { id: applicationId }, data: { status } });
      await tx.applicationStatusHistory.create({ data: { applicationId, fromStatus: application.status, toStatus: status, changedBy: deciderId, reason: reason || 'Final decision' } });
      if (status === ApplicationStatus.APPROVED) {
        await tx.beneficiary.create({
          data: { farmerId: application.farmerId, programmeId: application.programmeId, applicationId },
        });
      }
      return dec;
    });
    return result;
  }
}
