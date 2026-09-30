import { IsString, IsNumber, IsOptional } from 'class-validator';

export class CreateTimeSlotDTO {
  @IsString()
  startTime: string;

  @IsString()
  endTime: string;
}

export class UpdateTimeSlotDTO {
  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;
}

export class BulkCreateTimeSlotsDTO {
  @IsString()
  startTime: string;

  @IsNumber()
  durationMinutes: number;

  @IsNumber()
  count: number;
}
