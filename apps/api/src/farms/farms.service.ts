import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFarmDto } from './dto/create-farm.dto';
import { UpdateFarmDto } from './dto/update-farm.dto';

@Injectable()
export class FarmsService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateFarmDto) {
    return this.prisma.farm.create({
      data: {
        farmerId: dto.farmerId,
        name: dto.name,
        communityName: dto.communityName,
        lgaName: dto.lgaName,
        stateName: dto.stateName,
        sizeHectares: dto.sizeHectares,
        landOwnership: dto.landOwnership,
        farmingType: dto.farmingType,
        crops: dto.crops,
        latitude: dto.latitude,
        longitude: dto.longitude,
      },
    });
  }

  async findAll(query: { farmerId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.farmerId) where.farmerId = query.farmerId;
    const [farms, total] = await Promise.all([
      this.prisma.farm.findMany({ where, skip, take: limit, orderBy: { registeredAt: 'desc' } }),
      this.prisma.farm.count({ where }),
    ]);
    return { farms, total, page, limit };
  }

  async findById(id: string) {
    const farm = await this.prisma.farm.findUnique({ where: { id }, include: { farmer: { select: { id: true, name: true } } } });
    if (!farm) throw new NotFoundException('Farm not found.');
    return farm;
  }

  async update(id: string, dto: UpdateFarmDto) {
    await this.findById(id);
    return this.prisma.farm.update({
      where: { id },
      data: {
        name: dto.name,
        communityName: dto.communityName,
        lgaName: dto.lgaName,
        sizeHectares: dto.sizeHectares,
        landOwnership: dto.landOwnership,
        farmingType: dto.farmingType,
        crops: dto.crops,
        latitude: dto.latitude,
        longitude: dto.longitude,
      },
    });
  }
}
