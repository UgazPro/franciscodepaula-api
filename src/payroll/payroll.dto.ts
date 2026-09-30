import { IsInt, IsDateString, IsOptional } from 'class-validator';

export class CreatePayrollPeriodDTO {
  @IsInt()
  payrollHalf!: number;

  @IsInt()
  schoolYearId!: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class GeneratePayrollDTO {
  @IsInt()
  payrollPeriodId!: number;
}

export class PayRecordDTO {
  @IsOptional()
  @IsDateString()
  paymentDate?: string;
}

export class PreviewPayrollDTO {
  @IsInt()
  payrollPeriodId!: number;
}
