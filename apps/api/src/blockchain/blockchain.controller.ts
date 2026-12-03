import { Controller, Get, Post, Param, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { BlockchainService } from './blockchain.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('blockchain')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('blockchain')
export class BlockchainController {
  constructor(private blockchainService: BlockchainService) {}

  @Get('networks')
  getNetworks() { return this.blockchainService.getNetworks(); }

  @Get('contracts')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN)
  getContracts() { return this.blockchainService.getContracts(); }

  @Get('transactions/:id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR)
  getTransaction(@Param('id') id: string) { return this.blockchainService.getTransaction(id); }

  @Get('verify/:referenceType/:referenceId')
  verify(@Param('referenceType') referenceType: string, @Param('referenceId') referenceId: string) {
    return this.blockchainService.verify(referenceType, referenceId);
  }

  @Post('anchors/:id/verify')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR)
  verifyAnchor(@Param('id') id: string) { return this.blockchainService.verify('anchor', id); }

  @Get('health')
  @UseGuards(RolesGuard)
  @Roles(UserRole.SUPER_ADMIN)
  getHealth() { return this.blockchainService.getHealth(); }
}
