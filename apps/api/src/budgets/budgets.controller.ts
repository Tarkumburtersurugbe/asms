import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { BudgetsService } from './budgets.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@ApiTags('budgets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class BudgetsController {
  constructor(private budgetsService: BudgetsService) {}

  @Post('budgets')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN)
  createBudget(@Body() body: any) {
    return this.budgetsService.createBudget({ ...body, totalAmountKobo: BigInt(body.totalAmountKobo) });
  }

  @Get('budgets')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.AUDITOR)
  findBudgets(@Query() query: any) { return this.budgetsService.findAllBudgets(query); }

  @Post('budgets/:id/approve')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN)
  approveBudget(@Param('id') id: string) { return this.budgetsService.approveBudget(id); }

  @Post('allocations')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN)
  createAllocation(@Body() body: any) {
    return this.budgetsService.createAllocation({ ...body, amountKobo: BigInt(body.amountKobo) });
  }

  @Get('allocations')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.AUDITOR)
  findAllocations(@Query() query: any) { return this.budgetsService.findAllAllocations(query); }

  @Get('allocations/:id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.STATE_ADMIN, UserRole.LGA_ADMIN, UserRole.AUDITOR)
  findAllocation(@Param('id') id: string) { return this.budgetsService.findAllocationById(id); }
}
