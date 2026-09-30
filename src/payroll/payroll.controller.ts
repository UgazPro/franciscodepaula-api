import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { PayrollService } from './payroll.service';
import { CreatePayrollPeriodDTO, GeneratePayrollDTO, PayRecordDTO } from './payroll.dto';

@Controller('payroll')
export class PayrollController {
  constructor(private service: PayrollService) {}

  @Get('periods')
  getPeriods(
    @Query('payrollHalf') payrollHalf?: string,
    @Query('schoolYearId') schoolYearId?: string,
  ) {
    return this.service.getPeriods({
      payrollHalf: payrollHalf ? +payrollHalf : undefined,
      schoolYearId: schoolYearId ? +schoolYearId : undefined,
    });
  }

  @Post('periods')
  createPeriod(@Body() dto: CreatePayrollPeriodDTO) {
    return this.service.createPeriod(dto);
  }

  @Get('employees')
  getEmployees() {
    return this.service.getEmployees();
  }

  @Get('preview')
  preview(@Query('payrollPeriodId') payrollPeriodId: string) {
    return this.service.preview(+payrollPeriodId);
  }

  @Post('generate')
  generate(@Body() dto: GeneratePayrollDTO) {
    return this.service.generate(dto);
  }

  @Get('records')
  getRecords(
    @Query('payrollPeriodId') payrollPeriodId?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.service.getRecords({
      payrollPeriodId: payrollPeriodId ? +payrollPeriodId : undefined,
      employeeId: employeeId ? +employeeId : undefined,
    });
  }

  @Put('records/:id/pay')
  markAsPaid(@Param('id', ParseIntPipe) id: number, @Body() dto?: PayRecordDTO) {
    return this.service.markAsPaid(id, dto);
  }
}
