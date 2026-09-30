import { Module } from '@nestjs/common';
import { ScheduleConfigController } from './schedule-config.controller';
import { ScheduleConfigService } from './schedule-config.service';
import { PrismaService } from '@/prisma/prisma.service';

@Module({
  controllers: [ScheduleConfigController],
  providers: [ScheduleConfigService, PrismaService],
})
export class ScheduleConfigModule {}
