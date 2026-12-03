import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProgrammeDto } from './dto/create-programme.dto';
import { ProgrammeStatus } from '@prisma/client';

@Injectable()
export class ProgrammesService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateProgrammeDto, createdBy: string) {
    if (new Date(dto.closingDate) <= new Date(dto.startDate)) {
      throw new BadRequestException('Closing date must be after start date.');
    }
    return this.prisma.programme.create({
      data: {
        stateId: dto.stateId,
        name: dto.name,
        description: dto.description,
        category: dto.category,
        startDate: new Date(dto.startDate),
        closingDate: new Date(dto.closingDate),
        eligibilityCriteria: dto.eligibilityCriteria,
        beneficiaryLimit: dto.beneficiaryLimit,
        createdBy,
      },
    });
  }

  async findAll(query: { status?: ProgrammeStatus; stateId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.status) where.status = query.status;
    if (query.stateId) where.stateId = query.stateId;
    const [programmes, total] = await Promise.all([
      this.prisma.programme.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, include: { subsidyItems: true, _count: { select: { applications: true } } } }),
      this.prisma.programme.count({ where }),
    ]);
    return { programmes, total, page, limit };
  }

  async findById(id: string) {
    const p = await this.prisma.programme.findUnique({ where: { id }, include: { subsidyItems: true, lgaLinks: { include: { lga: true } }, _count: { select: { applications: true } } } });
    if (!p) throw new NotFoundException('Programme not found.');
    return p;
  }

  async update(id: string, data: Partial<CreateProgrammeDto>) {
    await this.findById(id);
    return this.prisma.programme.update({ where: { id }, data: { ...data, startDate: data.startDate ? new Date(data.startDate) : undefined, closingDate: data.closingDate ? new Date(data.closingDate) : undefined } });
  }

  async approve(id: string) {
    const p = await this.findById(id);
    if (p.status !== ProgrammeStatus.PENDING_APPROVAL && p.status !== ProgrammeStatus.DRAFT) {
      throw new BadRequestException('Programme is not in a state that can be approved.');
    }
    return this.prisma.programme.update({ where: { id }, data: { status: ProgrammeStatus.APPROVED } });
  }

  async publish(id: string) {
    const p = await this.findById(id);
    if (p.status !== ProgrammeStatus.APPROVED) throw new BadRequestException('Programme must be approved before publishing.');
    return this.prisma.programme.update({ where: { id }, data: { status: ProgrammeStatus.PUBLISHED } });
  }

  async activate(id: string) {
    return this.prisma.programme.update({ where: { id }, data: { status: ProgrammeStatus.ACTIVE } });
  }
}
