import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class LocationsService {
  constructor(private prisma: PrismaService) {}

  findAllStates() { return this.prisma.state.findMany({ orderBy: { name: 'asc' } }); }

  findLgasByState(stateId: string) {
    return this.prisma.lga.findMany({ where: { stateId }, orderBy: { name: 'asc' } });
  }

  findCommunitiesByLga(lgaId: string) {
    return this.prisma.community.findMany({ where: { lgaId }, orderBy: { name: 'asc' } });
  }

  createState(name: string, code: string) {
    return this.prisma.state.create({ data: { name, code } });
  }

  createLga(stateId: string, name: string, code: string) {
    return this.prisma.lga.create({ data: { stateId, name, code } });
  }

  createCommunity(lgaId: string, name: string) {
    return this.prisma.community.create({ data: { lgaId, name } });
  }
}
