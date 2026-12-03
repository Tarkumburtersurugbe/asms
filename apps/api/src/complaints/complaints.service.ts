import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ComplaintCategory, ComplaintStatus } from '@prisma/client';

@Injectable()
export class ComplaintsService {
  constructor(private prisma: PrismaService) {}

  async create(data: { farmerId: string; category: ComplaintCategory; description: string; isAnonymous?: boolean }) {
    return this.prisma.complaint.create({ data });
  }

  async findAll(query: { farmerId?: string; status?: ComplaintStatus; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.farmerId) where.farmerId = query.farmerId;
    if (query.status) where.status = query.status;
    const [complaints, total] = await Promise.all([
      this.prisma.complaint.findMany({ where, skip, take: limit, orderBy: { submittedAt: 'desc' }, include: { assignments: { include: { investigator: { select: { id: true, email: true } } } } } }),
      this.prisma.complaint.count({ where }),
    ]);
    return { complaints, total, page, limit };
  }

  async findById(id: string) {
    const c = await this.prisma.complaint.findUnique({ where: { id }, include: { farmer: { select: { id: true, name: true } }, assignments: { include: { investigator: { select: { id: true, email: true } } } }, actions: { include: { actor: { select: { id: true, email: true } } } } } });
    if (!c) throw new NotFoundException('Complaint not found.');
    return c;
  }

  async assign(id: string, investigatorId: string, assignedBy: string) {
    await this.findById(id);
    const assignment = await this.prisma.complaintAssignment.create({ data: { complaintId: id, investigatorId, assignedBy } });
    await this.prisma.complaint.update({ where: { id }, data: { status: ComplaintStatus.ASSIGNED } });
    return assignment;
  }

  async addAction(id: string, actorId: string, actionType: string, notes: string) {
    await this.findById(id);
    const action = await this.prisma.complaintAction.create({ data: { complaintId: id, actorId, actionType, notes } });
    await this.prisma.complaint.update({ where: { id }, data: { status: ComplaintStatus.INVESTIGATING } });
    return action;
  }

  async escalate(id: string) {
    const c = await this.findById(id);
    if (c.status === ComplaintStatus.ESCALATED) throw new BadRequestException('Complaint is already escalated.');
    return this.prisma.complaint.update({ where: { id }, data: { status: ComplaintStatus.ESCALATED } });
  }
}
