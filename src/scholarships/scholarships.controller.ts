import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ScholarshipsService } from './scholarships.service';
import { CreateScholarshipDTO, UpdateScholarshipDTO } from './scholarships.dto';

@Controller('scholarships')
export class ScholarshipsController {
  constructor(private service: ScholarshipsService) {}

  @Get()
  findAll(@Query('schoolYearId') schoolYearId?: string) {
    return this.service.findAll(schoolYearId ? +schoolYearId : undefined);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  @Post()
  create(@Body() dto: CreateScholarshipDTO) {
    return this.service.create(dto);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateScholarshipDTO) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}
