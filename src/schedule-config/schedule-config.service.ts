import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { CreateTimeSlotDTO, UpdateTimeSlotDTO, BulkCreateTimeSlotsDTO } from './schedule-config.dto';

@Injectable()
export class ScheduleConfigService {
  constructor(private prisma: PrismaService) {}

  async getTimeSlots() {
    try {
      const slots = await this.prisma.scheduleTimeSlot.findMany({
        orderBy: { id: 'asc' },
      });
      return { success: true, data: slots };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async createTimeSlot(data: CreateTimeSlotDTO) {
    try {
      const slot = await this.prisma.scheduleTimeSlot.create({
        data: {
          startTime: data.startTime,
          endTime: data.endTime,
        },
      });
      return { success: true, message: 'Horario creado exitosamente', data: slot };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async updateTimeSlot(id: number, data: UpdateTimeSlotDTO) {
    try {
      const existing = await this.prisma.scheduleTimeSlot.findUnique({ where: { id } });
      if (!existing) {
        return { success: false, message: 'Horario no encontrado' };
      }

      const slot = await this.prisma.scheduleTimeSlot.update({
        where: { id },
        data: {
          ...(data.startTime !== undefined && { startTime: data.startTime }),
          ...(data.endTime !== undefined && { endTime: data.endTime }),
        },
      });
      return { success: true, message: 'Horario actualizado exitosamente', data: slot };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async deleteTimeSlot(id: number) {
    try {
      const existing = await this.prisma.scheduleTimeSlot.findUnique({ where: { id } });
      if (!existing) {
        return { success: false, message: 'Horario no encontrado' };
      }

      await this.prisma.scheduleTimeSlot.delete({ where: { id } });
      return { success: true, message: 'Horario eliminado exitosamente' };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async bulkCreateTimeSlots(data: BulkCreateTimeSlotsDTO) {
    try {
      // Clear existing slots
      await this.prisma.scheduleTimeSlot.deleteMany();

      const slots: { startTime: string; endTime: string }[] = [];
      const [startHour, startMinute] = data.startTime.split(':').map(Number);

      let currentMinutes = startHour * 60 + startMinute;

      for (let i = 0; i < data.count; i++) {
        const fromH = Math.floor(currentMinutes / 60);
        const fromM = currentMinutes % 60;
        const toMinutes = currentMinutes + data.durationMinutes;
        const toH = Math.floor(toMinutes / 60);
        const toM = toMinutes % 60;

        slots.push({
          startTime: `${String(fromH).padStart(2, '0')}:${String(fromM).padStart(2, '0')}`,
          endTime: `${String(toH).padStart(2, '0')}:${String(toM).padStart(2, '0')}`,
        });

        currentMinutes = toMinutes;
      }

      await this.prisma.scheduleTimeSlot.createMany({ data: slots });
      const created = await this.prisma.scheduleTimeSlot.findMany({ orderBy: { id: 'asc' } });

      return { success: true, message: `${created.length} horarios creados exitosamente`, data: created };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }
}
