import { IsNumber, IsOptional, IsString, ValidateNested, IsArray, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class GradeItemDTO {
  @IsNumber()
  studentId!: number;

  @IsNumber()
  evaluationId!: number;

  @IsNumber()
  @Min(0)
  @Max(20)
  score!: number;

  @IsOptional()
  @IsString()
  observations?: string;
}

export class SaveGradesDTO {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GradeItemDTO)
  grades!: GradeItemDTO[];
}
