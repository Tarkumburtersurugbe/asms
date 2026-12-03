import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BudgetsService {
  constructor(private prisma: PrismaService) {}

  async createBudget(data: { programmeId: string; totalAmountKobo: bigint; currency?: string; financialYear: number; approvingAuthority: string }) {
    return this.prisma.budget.create({ data: { ...data, currency: data.currency || 'NGN' } });
  }

  async approveBudget(id: string) {
    const b = await this.prisma.budget.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Budget not found.');
    return this.prisma.budget.update({ where: { id }, data: { status: 'APPROVED', approvedAt: new Date() } });
  }

  async findAllBudgets(query: { programmeId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.programmeId) where.programmeId = query.programmeId;
    const [budgets, total] = await Promise.all([
      this.prisma.budget.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, include: { programme: { select: { id: true, name: true } }, allocations: true } }),
      this.prisma.budget.count({ where }),
    ]);
    return { budgets, total, page, limit };
  }

  async createAllocation(data: { budgetId: string; lgaId: string; amountKobo: bigint; approvalRef?: string }) {
    const budget = await this.prisma.budget.findUnique({ where: { id: data.budgetId }, include: { allocations: true } });
    if (!budget) throw new NotFoundException('Budget not found.');
    if (budget.status !== 'APPROVED') throw new BadRequestException('Budget must be approved before allocating.');
    const allocated = budget.allocations.reduce((sum, a) => sum + BigInt(a.amountKobo), BigInt(0));
    if (allocated + BigInt(data.amountKobo) > BigInt(budget.totalAmountKobo)) {
      throw new BadRequestException('Allocation exceeds remaining budget.');
    }
    return this.prisma.lgaAllocation.create({ data });
  }

  async findAllAllocations(query: { budgetId?: string; lgaId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.budgetId) where.budgetId = query.budgetId;
    if (query.lgaId) where.lgaId = query.lgaId;
    const [allocations, total] = await Promise.all([
      this.prisma.lgaAllocation.findMany({ where, skip, take: limit, orderBy: { allocatedAt: 'desc' }, include: { lga: { select: { id: true, name: true } }, budget: { select: { id: true, financialYear: true, status: true } } } }),
      this.prisma.lgaAllocation.count({ where }),
    ]);
    return { allocations, total, page, limit };
  }

  async findAllocationById(id: string) {
    const a = await this.prisma.lgaAllocation.findUnique({ where: { id }, include: { lga: true, budget: { include: { programme: true } } } });
    if (!a) throw new NotFoundException('Allocation not found.');
    return a;
  }
}
