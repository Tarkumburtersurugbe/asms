import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ApplicationStatus, ProgrammeStatus, VerificationStatus } from '@prisma/client';

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  async getSummary(lgaName?: string) {
    const farmerWhere: any = {};
    if (lgaName) farmerWhere.lgaName = { equals: lgaName, mode: 'insensitive' };

    const [
      totalFarmers,
      verifiedFarmers,
      pendingFarmers,
      activePrograms,
      totalApplications,
      approvedApplications,
      rejectedApplications,
      totalBeneficiaries,
      completedBatches,
      totalDistributionRecords,
    ] = await Promise.all([
      this.prisma.farmer.count({ where: farmerWhere }),
      this.prisma.farmer.count({ where: { ...farmerWhere, verificationStatus: VerificationStatus.VERIFIED } }),
      this.prisma.farmer.count({ where: { ...farmerWhere, verificationStatus: VerificationStatus.PENDING } }),
      this.prisma.programme.count({ where: { status: { in: [ProgrammeStatus.ACTIVE, ProgrammeStatus.PUBLISHED] } } }),
      this.prisma.application.count(),
      this.prisma.application.count({ where: { status: ApplicationStatus.APPROVED } }),
      this.prisma.application.count({ where: { status: ApplicationStatus.REJECTED } }),
      this.prisma.beneficiary.count(),
      this.prisma.distributionBatch.count({ where: { status: 'COMPLETED' } }),
      this.prisma.distributionRecord.count(),
    ]);

    return {
      farmers: { total: totalFarmers, verified: verifiedFarmers, pending: pendingFarmers, unverified: totalFarmers - verifiedFarmers - pendingFarmers },
      programmes: { active: activePrograms },
      applications: { total: totalApplications, approved: approvedApplications, rejected: rejectedApplications, pending: totalApplications - approvedApplications - rejectedApplications },
      beneficiaries: { total: totalBeneficiaries },
      distribution: { completedBatches, totalRecords: totalDistributionRecords },
    };
  }
}
