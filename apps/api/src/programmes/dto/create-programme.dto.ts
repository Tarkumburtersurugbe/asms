import { IsString, IsNotEmpty, IsEnum, IsDateString, IsOptional, IsInt, IsObject } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SubsidyCategory } from '@prisma/client';

export class CreateProgrammeDto {
  @ApiProperty() @IsString() @IsNotEmpty() stateId: string;
  @ApiProperty() @IsString() @IsNotEmpty() name: string;
  @ApiProperty() @IsString() @IsNotEmpty() description: string;
  @ApiProperty({ enum: SubsidyCategory }) @IsEnum(SubsidyCategory) category: SubsidyCategory;
  @ApiProperty() @IsDateString() startDate: string;
  @ApiProperty() @IsDateString() closingDate: string;
  @ApiPropertyOptional() @IsOptional() @IsObject() eligibilityCriteria?: object;
  @ApiPropertyOptional() @IsOptional() @IsInt() beneficiaryLimit?: number;
}
