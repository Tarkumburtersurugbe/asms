import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as argon2 from 'argon2';
import { UserRole, AccountStatus } from '@prisma/client';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findById(id: string) {
    return this.prisma.user.findUnique({ where: { id }, select: { id: true, email: true, role: true, status: true, mustChangePassword: true, stateId: true, lgaId: true, createdAt: true, lastLoginAt: true } });
  }

  async findAll(query: { role?: UserRole; lgaId?: string; page?: number; limit?: number }) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (query.role) where.role = query.role;
    if (query.lgaId) where.lgaId = query.lgaId;
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, select: { id: true, email: true, role: true, status: true, mustChangePassword: true, lgaId: true, stateId: true, createdAt: true } }),
      this.prisma.user.count({ where }),
    ]);
    return { users, total, page, limit };
  }

  async updateStatus(id: string, status: AccountStatus) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found.');
    return this.prisma.user.update({ where: { id }, data: { status } });
  }

  async resetPassword(id: string) {
    const tempPassword = `ASMS-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    const hash = await argon2.hash(tempPassword);
    await this.prisma.user.update({ where: { id }, data: { passwordHash: hash, mustChangePassword: true } });
    return { temporaryPassword: tempPassword };
  }
}
