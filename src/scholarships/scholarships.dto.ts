import { IsBoolean, IsDateString, IsNumber, IsOptional, IsString } from 'class-validator';

export class CreateScholarshipDTO {
  @IsNumber()
  studentId!: number;

  @IsNumber()
  schoolYearId!: number;

  @IsNumber()
  amount!: number;

  @IsNumber()
  assignedById!: number;

  @IsOptional()
  @IsDateString()
  assignedDate?: string;

  @IsDateString()
  startDate!: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsBoolean()
  status?: boolean;
}

export class UpdateScholarshipDTO {
  @IsOptional()
  @IsNumber()
  amount?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsBoolean()
  status?: boolean;
}
