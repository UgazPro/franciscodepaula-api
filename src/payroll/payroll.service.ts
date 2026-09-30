import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { CreatePayrollPeriodDTO, GeneratePayrollDTO, PayRecordDTO } from './payroll.dto';

@Injectable()
export class PayrollService {
  constructor(private prisma: PrismaService) {}

  async getPeriods(filters?: { payrollHalf?: number; schoolYearId?: number }) {
    try {
      const where: Prisma.PayrollPeriodWhereInput = {};
      if (filters?.payrollHalf) where.payrollHalf = filters.payrollHalf;
      if (filters?.schoolYearId) where.schoolYearId = filters.schoolYearId;

      const periods = await this.prisma.payrollPeriod.findMany({
        where,
        include: {
          schoolYear: true,
          payrollRecords: {
            include: {
              employee: {
                include: { user: { include: { person: true } } },
              },
            },
          },
        },
        orderBy: [{ schoolYear: { startDate: 'desc' } }, { payrollHalf: 'asc' }],
      });
      return { success: true, data: periods };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async createPeriod(data: CreatePayrollPeriodDTO) {
    try {
      const existing = await this.prisma.payrollPeriod.findUnique({
        where: { payrollHalf_schoolYearId: { payrollHalf: data.payrollHalf, schoolYearId: data.schoolYearId } },
      });
      if (existing) {
        return { success: false, message: 'Ya existe un período para esta quincena.' };
      }

      const period = await this.prisma.payrollPeriod.create({
        data: {
          payrollHalf: data.payrollHalf,
          schoolYearId: data.schoolYearId,
          startDate: data.startDate ? new Date(data.startDate) : null,
          endDate: data.endDate ? new Date(data.endDate) : null,
        },
      });
      return { success: true, message: 'Período creado exitosamente', data: period };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async getEmployees() {
    try {
      const employees = await this.prisma.employee.findMany({
        include: {
          user: {
            include: {
              person: true,
              userRoles: { include: { role: true } },
            },
          },
        },
        orderBy: { id: 'asc' },
      });

      const result = employees.map((emp) => {
        const roles = emp.user.userRoles.map((ur) => ur.role.role);
        return {
          id: emp.id,
          firstName: emp.user.person.firstNames,
          lastName: emp.user.person.lastNames,
          identification: emp.user.person.identificationNumber,
          roles,
          type: emp.type,
          salary: emp.salary ? Number(emp.salary) : null,
          hireDate: emp.hireDate,
        };
      });

      return { success: true, data: result };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  private async calculateTeacherHours(employeeId: number, startDate: Date, endDate: Date): Promise<number> {
    const activeSchoolYear = await this.prisma.schoolYear.findFirst({
      where: { isActive: true },
    });
    if (!activeSchoolYear) return 0;

    const teachingGroups = await this.prisma.teachingGroup.findMany({
      where: {
        teacherId: employeeId,
        schoolYearId: activeSchoolYear.id,
        status: true,
      },
      include: {
        teachingGroupSchedules: true,
      },
    });

    // Group slots by (dayOfWeek, hour) to count unique hours per day
    const slotsByDay = new Map<number, Set<number>>();
    for (const tg of teachingGroups) {
      for (const tgs of tg.teachingGroupSchedules) {
        if (!slotsByDay.has(tgs.dayOfWeek)) slotsByDay.set(tgs.dayOfWeek, new Set());
        slotsByDay.get(tgs.dayOfWeek)!.add(tgs.hour);
      }
    }

    let totalHours = 0;
    const current = new Date(startDate);
    while (current <= endDate) {
      const dayOfWeek = current.getDay(); // 0=Sun, 1=Mon...5=Fri, 6=Sat
      if (dayOfWeek >= 1 && dayOfWeek <= 5) {
        const hoursForDay = slotsByDay.get(dayOfWeek);
        if (hoursForDay) totalHours += hoursForDay.size;
      }
      current.setDate(current.getDate() + 1);
    }

    return totalHours;
  }

  async preview(payrollPeriodId: number) {
    try {
      const period = await this.prisma.payrollPeriod.findUnique({
        where: { id: payrollPeriodId },
      });
      if (!period) {
        return { success: false, message: 'Período no encontrado' };
      }

      const existingRecords = await this.prisma.payrollRecord.findMany({
        where: { payrollPeriodId },
      });
      if (existingRecords.length > 0) {
        return { success: false, message: 'La nómina para este período ya fue generada.' };
      }

      const employees = await this.getEmployees();
      if (!employees.success) return employees;

      // Get latest exchange rate
      const exchange = await this.prisma.exchange.findFirst({
        orderBy: { date: 'desc' },
      });
      const exchangeRate = exchange ? Number(exchange.rate) : 1;

      // Get latest teacher hour cost
      const teacherHourCost = await this.prisma.teacherHourCost.findFirst({
        orderBy: { createdAt: 'desc' },
      });
      const costPerHour = teacherHourCost ? Number(teacherHourCost.costPerHour) : 0;

      const startDate = period.startDate ?? new Date();
      const endDate = period.endDate ?? new Date();

      const previewData = await Promise.all(
        employees.data.map(async (emp) => {
          if (emp.type === 'variado') {
            // Docente: hours × costPerHour (in USD) → convert to VES
            const workedHours = await this.calculateTeacherHours(emp.id, startDate, endDate);
            const grossSalary = workedHours * costPerHour * exchangeRate;
            return {
              employeeId: emp.id,
              firstName: emp.firstName,
              lastName: emp.lastName,
              identification: emp.identification,
              type: emp.type,
              grossSalary,
              teacherHourCostId: teacherHourCost?.id ?? null,
              costPerHour,
              workedHours,
            };
          } else {
            // Fijo: salary (USD) / 2 → convert to VES
            const salary = emp.salary ?? 0;
            const grossSalary = (salary / 2) * exchangeRate;
            return {
              employeeId: emp.id,
              firstName: emp.firstName,
              lastName: emp.lastName,
              identification: emp.identification,
              type: emp.type,
              grossSalary,
              teacherHourCostId: null,
              costPerHour: null,
              workedHours: null,
            };
          }
        }),
      );

      return { success: true, data: previewData };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async generate(data: GeneratePayrollDTO) {
    try {
      const period = await this.prisma.payrollPeriod.findUnique({
        where: { id: data.payrollPeriodId },
      });
      if (!period) {
        return { success: false, message: 'Período no encontrado' };
      }

      const existingRecords = await this.prisma.payrollRecord.findMany({
        where: { payrollPeriodId: data.payrollPeriodId },
      });
      if (existingRecords.length > 0) {
        return { success: false, message: 'La nómina para este período ya fue generada.' };
      }

      // Get latest exchange rate
      const exchange = await this.prisma.exchange.findFirst({
        orderBy: { date: 'desc' },
      });

      const previewResult = await this.preview(data.payrollPeriodId);
      if (!previewResult.success) return previewResult;

      const records = await this.prisma.$transaction(
        previewResult.data!.map((item) =>
          this.prisma.payrollRecord.create({
            data: {
              employeeId: item.employeeId,
              payrollPeriodId: data.payrollPeriodId,
              grossSalary: item.grossSalary,
              currency: 'VES',
              teacherHourCostId: item.teacherHourCostId,
              exchangeId: exchange?.id ?? null,
            },
          }),
        ),
      );

      return { success: true, message: 'Nómina generada exitosamente', data: records };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async getRecords(filters?: { payrollPeriodId?: number; employeeId?: number }) {
    try {
      const where: Prisma.PayrollRecordWhereInput = {};
      if (filters?.payrollPeriodId) where.payrollPeriodId = filters.payrollPeriodId;
      if (filters?.employeeId) where.employeeId = filters.employeeId;

      const records = await this.prisma.payrollRecord.findMany({
        where,
        include: {
          employee: {
            include: { user: { include: { person: true } } },
          },
          payrollPeriod: { include: { schoolYear: true } },
          teacherHourCost: true,
          exchange: true,
          adjustments: true,
        },
        orderBy: [{ payrollPeriod: { schoolYear: { startDate: 'desc' } } }, { payrollPeriod: { payrollHalf: 'asc' } }],
      });
      return { success: true, data: records };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async markAsPaid(id: number, data?: PayRecordDTO) {
    try {
      const record = await this.prisma.payrollRecord.findUnique({ where: { id } });
      if (!record) {
        return { success: false, message: 'Registro de nómina no encontrado' };
      }

      const updated = await this.prisma.payrollRecord.update({
        where: { id },
        data: {
          paymentDate: data?.paymentDate ? new Date(data.paymentDate) : new Date(),
        },
        include: {
          employee: { include: { user: { include: { person: true } } } },
          payrollPeriod: { include: { schoolYear: true } },
          teacherHourCost: true,
          exchange: true,
        },
      });
      return { success: true, message: 'Marcado como pagado', data: updated };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }
}
