import { IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';

export class CreateScheduleDTO {
  @IsOptional()
  @IsInt()
  teachingGroupId?: number;

  @IsOptional()
  @IsString()
  classroom?: string;

  @IsInt()
  dayOfWeek!: number;

  @IsInt()
  hour!: number;

  @IsInt()
  order!: number;

  @IsOptional()
  @IsBoolean()
  isRecess?: boolean;
}

export class CreateCRPScheduleDTO {
  @IsString()
  groupName!: string;

  @IsOptional()
  @IsString()
  classroom?: string;

  @IsInt()
  dayOfWeek!: number;

  @IsInt()
  hour!: number;

  @IsInt()
  order!: number;
}

export class AssignAllCRPDTO {
  @IsOptional()
  @IsString()
  classroom?: string;

  @IsInt()
  dayOfWeek!: number;

  @IsInt()
  hour!: number;

  @IsInt()
  order!: number;
}
