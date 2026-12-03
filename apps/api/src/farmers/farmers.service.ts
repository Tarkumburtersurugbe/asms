import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFarmerDto } from './dto/create-farmer.dto';
import { UpdateFarmerDto } from './dto/update-farmer.dto';

function nextFarmerId(existing: string[]): string {
  const numbers = existing
    .map((id) => parseInt(id.split('-').pop() || '0', 10))
    .filter((n) => !isNaN(n));
  const next = numbers.length > 0 ? Math.max(...numbers) + 1 : 1;
  return `ASMS-USH-${String(next).padStart(6, '0')}`;
}

@Injectable()
export class FarmersService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateFarmerDto, userId: string) {
    const existing = await this.prisma.farmer.findMany({ select: { id: true } });
    const id = nextFarmerId(existing.map((f) => f.id));

    const duplicate = await this.prisma.farmer.findFirst({
      where: { name: { equals: dto.name, mode: 'insensitive' } },
    });
    if (duplicate) throw new ConflictException('A farmer with that name already exists. Review for duplicates.');

    return this.prisma.farmer.create({
      data: {
        id,
        userId,
        name: dto.name,
        phone: dto.phone,
        phoneNormalized: dto.phone.replace(/\D/g, ''),
        communityId: dto.communityId,
        communityName: dto.communityName,
        lgaName: dto.lgaName,
        stateName: dto.stateName,
        dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : undefined,
        gender: dto.gender,
        farmingExperience: dto.farmingExperience,
      },
      include: { farms: true },
    });
  }

  async findAll(query: { communityId?: string; lgaName?: string; verificationStatus?: string; search?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.communityId) where.communityId = query.communityId;
    if (query.lgaName) where.lgaName = { equals: query.lgaName, mode: 'insensitive' };
    if (query.verificationStatus) where.verificationStatus = query.verificationStatus;
    if (query.search) where.name = { contains: query.search, mode: 'insensitive' };
    const [farmers, total] = await Promise.all([
      this.prisma.farmer.findMany({ where, skip, take: limit, orderBy: { joinedAt: 'desc' }, include: { farms: { select: { id: true } }, user: { select: { email: true } } } }),
      this.prisma.farmer.count({ where }),
    ]);
    return { farmers, total, page, limit };
  }

  async findById(id: string) {
    const farmer = await this.prisma.farmer.findUnique({
      where: { id },
      include: { farms: true, verifications: { orderBy: { verifiedAt: 'desc' } }, user: { select: { email: true, status: true } } },
    });
    if (!farmer) throw new NotFoundException('Farmer not found.');
    return farmer;
  }

  async update(id: string, dto: UpdateFarmerDto) {
    await this.findById(id);
    return this.prisma.farmer.update({
      where: { id },
      data: {
        name: dto.name,
        phone: dto.phone,
        phoneNormalized: dto.phone?.replace(/\D/g, ''),
        communityId: dto.communityId,
        communityName: dto.communityName,
        lgaName: dto.lgaName,
        dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : undefined,
        gender: dto.gender,
        farmingExperience: dto.farmingExperience,
      },
    });
  }

  async findByUserId(userId: string) {
    return this.prisma.farmer.findUnique({ where: { userId }, include: { farms: true, user: { select: { email: true } } } });
  }
}
