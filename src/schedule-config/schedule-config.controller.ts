import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { ScheduleConfigService } from './schedule-config.service';
import { CreateTimeSlotDTO, UpdateTimeSlotDTO, BulkCreateTimeSlotsDTO } from './schedule-config.dto';

@Controller('schedule-config')
export class ScheduleConfigController {
  constructor(private readonly scheduleConfigService: ScheduleConfigService) {}

  @Get('time-slots')
  getTimeSlots() {
    return this.scheduleConfigService.getTimeSlots();
  }

  @Post('time-slots')
  createTimeSlot(@Body() data: CreateTimeSlotDTO) {
    return this.scheduleConfigService.createTimeSlot(data);
  }

  @Put('time-slots/:id')
  updateTimeSlot(@Param('id', ParseIntPipe) id: number, @Body() data: UpdateTimeSlotDTO) {
    return this.scheduleConfigService.updateTimeSlot(id, data);
  }

  @Delete('time-slots/:id')
  deleteTimeSlot(@Param('id', ParseIntPipe) id: number) {
    return this.scheduleConfigService.deleteTimeSlot(id);
  }

  @Post('time-slots/bulk')
  bulkCreateTimeSlots(@Body() data: BulkCreateTimeSlotsDTO) {
    return this.scheduleConfigService.bulkCreateTimeSlots(data);
  }
}
