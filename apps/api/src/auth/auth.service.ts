import { Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction, User } from '@prisma/client';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private auditService: AuditService,
  ) {}

  async validateUser(email: string, password: string): Promise<User | null> {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user) {
      await argon2.verify('$argon2id$v=19$m=65536,t=3,p=4$placeholder', 'dummy'); // timing safe
      return null;
    }
    const valid = await argon2.verify(user.passwordHash, password);
    return valid ? user : null;
  }

  async login(user: User, ip?: string) {
    if (user.status === 'SUSPENDED') throw new UnauthorizedException('Your account has been suspended.');
    const payload = { sub: user.id, email: user.email, role: user.role };
    const token = this.jwtService.sign(payload);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.auditService.log({ actorId: user.id, action: AuditAction.LOGIN, resourceType: 'auth', resourceId: user.id, ipAddress: ip });
    return {
      accessToken: token,
      user: this.publicUser(user),
    };
  }

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (existing) throw new BadRequestException('An account with that email already exists.');
    const hash = await argon2.hash(dto.password);
    const user = await this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase(),
        passwordHash: hash,
        role: dto.role,
        status: 'ACTIVE',
        mustChangePassword: dto.mustChangePassword ?? false,
        stateId: dto.stateId,
        lgaId: dto.lgaId,
      },
    });
    return { user: this.publicUser(user) };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const valid = await argon2.verify(user.passwordHash, dto.currentPassword);
    if (!valid) throw new UnauthorizedException('The current password is incorrect.');
    if (dto.newPassword.length < 12 || dto.newPassword.length > 128) {
      throw new BadRequestException('New password must be 12 to 128 characters.');
    }
    const hash = await argon2.hash(dto.newPassword);
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: hash, mustChangePassword: false },
    });
    await this.auditService.log({ actorId: userId, action: AuditAction.PASSWORD_CHANGE, resourceType: 'auth', resourceId: userId });
    return { user: this.publicUser(updated) };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { farmer: true } });
    return { user: this.publicUser(user) };
  }

  publicUser(user: any) {
    const { passwordHash, ...rest } = user;
    return rest;
  }
}
