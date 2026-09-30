import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { CreateScholarshipDTO, UpdateScholarshipDTO } from './scholarships.dto';

@Injectable()
export class ScholarshipsService {
  constructor(private prisma: PrismaService) {}

  async findAll(schoolYearId?: number) {
    try {
      const where = schoolYearId ? { schoolYearId } : {};
      const scholarships = await this.prisma.studentScholarship.findMany({
        where,
        include: {
          student: {
            include: {
              person: true,
            },
          },
          schoolYear: true,
          assignedBy: {
            include: {
              user: {
                include: {
                  person: true,
                },
              },
            },
          },
        },
        orderBy: { id: 'asc' },
      });
      return { success: true, data: scholarships };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async findOne(id: number) {
    try {
      const scholarship = await this.prisma.studentScholarship.findUnique({
        where: { id },
        include: {
          student: {
            include: {
              person: true,
            },
          },
          schoolYear: true,
          assignedBy: {
            include: {
              user: {
                include: {
                  person: true,
                },
              },
            },
          },
        },
      });
      if (!scholarship) {
        return { success: false, message: 'Beca no encontrada' };
      }
      return { success: true, data: scholarship };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async create(data: CreateScholarshipDTO) {
    try {
      const activeScholarship = await this.prisma.studentScholarship.findFirst({
        where: {
          studentId: data.studentId,
          schoolYearId: data.schoolYearId,
          status: true,
        },
      });

      if (activeScholarship) {
        return {
          success: false,
          message: 'Este estudiante ya tiene una beca activa para este año escolar.',
        };
      }

      const lastCancelled = await this.prisma.studentScholarship.findFirst({
        where: {
          studentId: data.studentId,
          schoolYearId: data.schoolYearId,
          status: false,
          endDate: { not: null },
        },
        orderBy: { endDate: 'desc' },
      });

      if (lastCancelled?.endDate) {
        const newStart = new Date(data.startDate);
        const lastEnd = new Date(lastCancelled.endDate);
        if (newStart <= lastEnd) {
          return {
            success: false,
            message: 'La fecha de inicio debe ser posterior a la fecha de fin de la beca anterior.',
          };
        }
      }

      const scholarship = await this.prisma.studentScholarship.create({
        data: {
          studentId: data.studentId,
          schoolYearId: data.schoolYearId,
          amount: data.amount,
          assignedById: data.assignedById,
          assignedDate: data.assignedDate ? new Date(data.assignedDate) : new Date(),
          startDate: new Date(data.startDate),
          endDate: data.endDate ? new Date(data.endDate) : null,
          reason: data.reason ?? null,
          status: true,
        },
        include: {
          student: {
            include: { person: true },
          },
          schoolYear: true,
          assignedBy: {
            include: {
              user: {
                include: { person: true },
              },
            },
          },
        },
      });
      return { success: true, message: 'Beca asignada exitosamente', data: scholarship };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async update(id: number, data: UpdateScholarshipDTO) {
    try {
      const existing = await this.prisma.studentScholarship.findUnique({ where: { id } });
      if (!existing) {
        return { success: false, message: 'Beca no encontrada' };
      }

      const scholarship = await this.prisma.studentScholarship.update({
        where: { id },
        data: {
          ...(data.amount !== undefined && { amount: data.amount }),
          ...(data.startDate !== undefined && { startDate: new Date(data.startDate) }),
          ...(data.endDate !== undefined && { endDate: data.endDate ? new Date(data.endDate) : null }),
          ...(data.reason !== undefined && { reason: data.reason }),
          ...(data.status !== undefined && { status: data.status }),
        },
        include: {
          student: {
            include: {
              person: true,
            },
          },
          schoolYear: true,
          assignedBy: {
            include: {
              user: {
                include: {
                  person: true,
                },
              },
            },
          },
        },
      });
      return { success: true, message: 'Beca actualizada exitosamente', data: scholarship };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }

  async remove(id: number) {
    try {
      const existing = await this.prisma.studentScholarship.findUnique({ where: { id } });
      if (!existing) {
        return { success: false, message: 'Beca no encontrada' };
      }

      const studentFees = await this.prisma.studentFee.findMany({
        where: {
          studentId: existing.studentId,
          fee: { schoolYearId: existing.schoolYearId },
        },
        select: { id: true },
      });

      if (studentFees.length > 0) {
        const endDate = existing.endDate ?? new Date();
        const hasPaymentsInRange = await this.prisma.studentFeePayment.findFirst({
          where: {
            studentFeeId: { in: studentFees.map((sf) => sf.id) },
            payment: {
              paymentDate: {
                gte: new Date(existing.startDate),
                lte: endDate,
              },
            },
          },
        });

        if (hasPaymentsInRange) {
          return {
            success: false,
            message: 'No se puede eliminar: existen pagos realizados durante el período de esta beca.',
          };
        }
      }

      await this.prisma.studentScholarship.delete({ where: { id } });
      return { success: true, message: 'Beca eliminada exitosamente' };
    } catch (error) {
      throw new BadRequestException(String(error));
    }
  }
}
