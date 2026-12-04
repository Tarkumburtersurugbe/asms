import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { resolve } from 'node:path';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { FarmersModule } from './farmers/farmers.module';
import { FarmsModule } from './farms/farms.module';
import { LocationsModule } from './locations/locations.module';
import { VerificationsModule } from './verifications/verifications.module';
import { ProgrammesModule } from './programmes/programmes.module';
import { ApplicationsModule } from './applications/applications.module';
import { BeneficiariesModule } from './beneficiaries/beneficiaries.module';
import { BudgetsModule } from './budgets/budgets.module';
import { DistributionsModule } from './distributions/distributions.module';
import { ComplaintsModule } from './complaints/complaints.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ReportsModule } from './reports/reports.module';
import { AuditModule } from './audit/audit.module';
import { BlockchainModule } from './blockchain/blockchain.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: resolve(__dirname, '../../../.env'),
      isGlobal: true,
    }),
    PrismaModule,
    AuthModule,
    UsersModule,
    FarmersModule,
    FarmsModule,
    LocationsModule,
    VerificationsModule,
    ProgrammesModule,
    ApplicationsModule,
    BeneficiariesModule,
    BudgetsModule,
    DistributionsModule,
    ComplaintsModule,
    NotificationsModule,
    ReportsModule,
    AuditModule,
    BlockchainModule,
  ],
})
export class AppModule {}
