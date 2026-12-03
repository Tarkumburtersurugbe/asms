import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { BeneficiariesService } from './beneficiaries.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('beneficiaries')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OFFICER, UserRole.LGA_ADMIN, UserRole.STATE_ADMIN, UserRole.AUDITOR, UserRole.SUPER_ADMIN)
@Controller('beneficiaries')
export class BeneficiariesController {
  constructor(private beneficiariesService: BeneficiariesService) {}

  @Get()
  findAll(@Query() query: any) { return this.beneficiariesService.findAll(query); }

  @Get(':id')
  findOne(@Param('id') id: string) { return this.beneficiariesService.findById(id); }
}
