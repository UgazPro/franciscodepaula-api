import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { CreateScheduleDTO } from './schedule.dto';
import { badResponse } from '@/utilities/base.dto';

// Recess is fixed per year level: which slot ID is recess for each highSchoolLevelId
const RECESS_BY_LEVEL: Record<number, number> = {
  1: 3, // 1er Año: slot 3 (08:20-09:00)
  2: 3, // 2do Año: slot 3 (08:20-09:00)
  3: 5, // 3er Año: slot 5 (09:40-10:20)
  4: 5, // 4to Año: slot 5 (09:40-10:20)
  5: 5, // 5to Año: slot 5 (09:40-10:20)
};

@Injectable()
export class ScheduleService {
  constructor(private prisma: PrismaService) {}

  async getTeacherSchedule(teacherId: number) {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
      });
      if (!activeSchoolYear) {
        return { success: false, message: 'No hay año escolar activo', data: [] };
      }

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: { teacherId, schoolYearId: activeSchoolYear.id, status: true },
        include: {
          levelSubject: { include: { subject: true, highSchoolLevel: true } },
          section: { include: { highSchoolLevel: true } },
          teachingGroupSchedules: true,
        },
      });

      const schedules: Array<{
        id: number; teachingGroupId: number | null; subject: string; subjectCode: string | null;
        level: string | null; section: string | null; groupName: string | null;
        isSpecialGroup: boolean; teacherName?: string; dayOfWeek: number; hour: number;
        order: number; classroom: string | null; isRecess: boolean;
      }> = teachingGroups.flatMap((tg) =>
        tg.teachingGroupSchedules.map((tgs) => ({
          id: tgs.id,
          teachingGroupId: tg.id,
          subject: tg.levelSubject.subject.subject,
          subjectCode: tg.levelSubject.subject.code,
          level: tg.levelSubject.highSchoolLevel.level,
          section: tg.section ? tg.section.section : null,
          groupName: tg.groupName,
          isSpecialGroup: tg.isSpecialGroup,
          dayOfWeek: tgs.dayOfWeek,
          hour: tgs.hour,
          order: tgs.order,
          classroom: tgs.classroom,
          isRecess: false,
        })),
      );

      // Include automatic recess entries per year level the teacher teaches
      const yearLevels = new Map<number, string>();
      for (const tg of teachingGroups) {
        if (tg.section) {
          yearLevels.set(tg.section.highSchoolLevel.id, tg.section.highSchoolLevel.level);
        }
      }
      for (const [levelId, levelName] of yearLevels) {
        const recessSlot = RECESS_BY_LEVEL[levelId];
        if (recessSlot) {
          for (const day of [1, 2, 3, 4, 5]) {
            schedules.push({
              id: -(levelId * 10 + day),
              teachingGroupId: null,
              subject: 'Receso',
              subjectCode: 'REC',
              level: levelName,
              section: null,
              groupName: null,
              isSpecialGroup: false,
              dayOfWeek: day,
              hour: recessSlot,
              order: 1,
              classroom: null,
              isRecess: true,
            });
          }
        }
      }

      return { success: true, message: 'OK', data: schedules };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async getSectionSchedule(sectionId: number) {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
      });
      if (!activeSchoolYear) {
        return { success: false, message: 'No hay año escolar activo', data: [] };
      }

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: { sectionId, schoolYearId: activeSchoolYear.id, status: true },
        include: {
          levelSubject: { include: { subject: true, highSchoolLevel: true } },
          employee: { include: { user: { include: { person: true } } } },
          teachingGroupSchedules: true,
        },
      });

      const schedules: Array<{
        id: number; teachingGroupId: number | null; subject: string; subjectCode: string | null;
        teacherName: string | null; level: string | null; groupName: string | null;
        isSpecialGroup: boolean; dayOfWeek: number; hour: number; order: number;
        classroom: string | null; isRecess: boolean;
      }> = teachingGroups.flatMap((tg) =>
        tg.teachingGroupSchedules.map((tgs) => ({
          id: tgs.id,
          teachingGroupId: tg.id,
          subject: tg.levelSubject.subject.subject,
          subjectCode: tg.levelSubject.subject.code,
          teacherName: tg.employee
            ? `${tg.employee.user.person.firstNames} ${tg.employee.user.person.lastNames}`
            : 'Sin asignar',
          level: tg.levelSubject.highSchoolLevel.level,
          groupName: tg.groupName,
          isSpecialGroup: tg.isSpecialGroup,
          dayOfWeek: tgs.dayOfWeek,
          hour: tgs.hour,
          order: tgs.order,
          classroom: tgs.classroom,
          isRecess: false,
        })),
      );

      // Include automatic recess entries based on section's year level
      const section = await this.prisma.section.findUnique({
        where: { id: sectionId },
      });
      if (section) {
        const recessSlot = RECESS_BY_LEVEL[section.highSchoolLevelId];
        if (recessSlot) {
          for (const day of [1, 2, 3, 4, 5]) {
            schedules.push({
              id: -(section.highSchoolLevelId * 10 + day),
              teachingGroupId: null,
              subject: 'Receso',
              subjectCode: 'REC',
              teacherName: null,
              level: null,
              groupName: null,
              isSpecialGroup: false,
              dayOfWeek: day,
              hour: recessSlot,
              order: 1,
              classroom: null,
              isRecess: true,
            });
          }
        }
      }

      return { success: true, message: 'OK', data: schedules };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async assignSchedule(data: CreateScheduleDTO) {
    try {
      if (!data.teachingGroupId) {
        return { success: false, message: 'teachingGroupId es requerido', data: null };
      }

      const existing = await this.prisma.teachingGroupSchedule.findUnique({
        where: { teachingGroupId: data.teachingGroupId },
      });
      if (existing) {
        return { success: false, message: 'Este grupo ya tiene asignado un horario', data: null };
      }

      const tg = await this.prisma.teachingGroup.findUnique({
        where: { id: data.teachingGroupId },
        include: {
          employee: true,
          section: true,
        },
      });
      if (!tg) {
        return { success: false, message: 'Grupo de enseñanza no encontrado', data: null };
      }

      // Recess validation: block if section's year level has recess at this slot
      if (tg.sectionId) {
        const section = await this.prisma.section.findUnique({
          where: { id: tg.sectionId },
        });
        if (section) {
          const recessSlot = RECESS_BY_LEVEL[section.highSchoolLevelId];
          if (recessSlot && data.hour === recessSlot) {
            return { success: false, message: 'Este horario es de receso para este año', data: null };
          }
        }
      }

      // Teacher conflict check (teacher cannot teach 2 groups at same time)
      const conflictingTeacherSchedule = await this.prisma.teachingGroupSchedule.findFirst({
        where: {
          dayOfWeek: data.dayOfWeek,
          hour: data.hour,
          teachingGroup: {
            teacherId: tg.teacherId,
            id: { not: data.teachingGroupId },
            status: true,
          },
        },
      });
      if (conflictingTeacherSchedule) {
        return { success: false, message: 'El docente ya tiene otro grupo asignado en este horario', data: null };
      }

      // Section conflict check — no split class allowed
      if (tg.sectionId) {
        const conflictingSectionSchedule = await this.prisma.teachingGroupSchedule.findFirst({
          where: {
            dayOfWeek: data.dayOfWeek,
            hour: data.hour,
            teachingGroup: {
              sectionId: tg.sectionId,
              id: { not: data.teachingGroupId },
              status: true,
            },
          },
        });
        if (conflictingSectionSchedule) {
          return { success: false, message: 'La sección ya tiene otra materia asignada en este horario', data: null };
        }
      }

      const schedule = await this.prisma.teachingGroupSchedule.create({
        data: {
          teachingGroupId: data.teachingGroupId,
          classroom: data.classroom,
          dayOfWeek: data.dayOfWeek,
          hour: data.hour,
          order: data.order,
        },
        include: {
          teachingGroup: {
            include: {
              levelSubject: { include: { subject: true } },
            },
          },
        },
      });

      return { success: true, message: 'Horario asignado exitosamente', data: schedule };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async removeSchedule(id: number) {
    try {
      const existing = await this.prisma.teachingGroupSchedule.findUnique({
        where: { id },
      });
      if (!existing) {
        return { success: false, message: 'Horario no encontrado', data: null };
      }

      await this.prisma.teachingGroupSchedule.delete({ where: { id } });
      return { success: true, message: 'Horario removido exitosamente', data: null };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async getCRPSchedule(groupName: string) {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
      });
      if (!activeSchoolYear) {
        return { success: false, message: 'No hay año escolar activo', data: [] };
      }

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: {
          groupName,
          isSpecialGroup: true,
          schoolYearId: activeSchoolYear.id,
          status: true,
        },
        include: {
          levelSubject: { include: { subject: true, highSchoolLevel: true } },
          employee: { include: { user: { include: { person: true } } } },
          teachingGroupSchedules: true,
        },
      });

      const schedules = teachingGroups.flatMap((tg) =>
        tg.teachingGroupSchedules.map((tgs) => ({
          id: tgs.id,
          teachingGroupId: tg.id,
          subject: tg.levelSubject.subject.subject,
          subjectCode: tg.levelSubject.subject.code,
          teacherName: tg.employee
            ? `${tg.employee.user.person.firstNames} ${tg.employee.user.person.lastNames}`
            : 'Sin asignar',
          level: tg.levelSubject.highSchoolLevel.level,
          groupName: tg.groupName,
          isSpecialGroup: tg.isSpecialGroup,
          dayOfWeek: tgs.dayOfWeek,
          hour: tgs.hour,
          order: tgs.order,
          classroom: tgs.classroom,
          isRecess: false,
        })),
      );

      return { success: true, message: 'OK', data: schedules };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async assignCRPSchedule(groupName: string, dayOfWeek: number, hour: number, order: number, classroom?: string) {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
      });
      if (!activeSchoolYear) {
        return { success: false, message: 'No hay año escolar activo', data: null };
      }

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: {
          groupName,
          isSpecialGroup: true,
          schoolYearId: activeSchoolYear.id,
          status: true,
        },
      });

      if (!teachingGroups.length) {
        return { success: false, message: 'No se encontraron grupos para este CRP', data: null };
      }

      const results: { teachingGroupId: number; success: boolean; message: string }[] = [];

      for (const tg of teachingGroups) {
        const existing = await this.prisma.teachingGroupSchedule.findUnique({
          where: { teachingGroupId: tg.id },
        });
        if (existing) {
          results.push({ teachingGroupId: tg.id, success: false, message: 'Ya tiene este horario' });
          continue;
        }

        const conflictingTeacher = await this.prisma.teachingGroupSchedule.findFirst({
          where: {
            dayOfWeek,
            hour,
            teachingGroup: {
              teacherId: tg.teacherId,
              id: { not: tg.id },
              status: true,
            },
          },
        });
        if (conflictingTeacher) {
          results.push({ teachingGroupId: tg.id, success: false, message: 'Docente con conflicto' });
          continue;
        }

        await this.prisma.teachingGroupSchedule.create({
          data: {
            teachingGroupId: tg.id,
            classroom,
            dayOfWeek,
            hour,
            order,
          },
        });
        results.push({ teachingGroupId: tg.id, success: true, message: 'Asignado' });
      }

      const allAssigned = results.every((r) => r.success);
      const noneAssigned = results.every((r) => !r.success);

      if (noneAssigned) {
        return { success: false, message: 'Ningún nivel pudo ser asignado (conflictos)', data: results };
      }

      return {
        success: true,
        message: allAssigned
          ? 'CRP asignado a todos los niveles'
          : 'CRP asignado parcialmente (algunos niveles tenían conflictos)',
        data: results,
      };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async getAllCRPSchedules() {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
      });
      if (!activeSchoolYear) {
        return { success: false, message: 'No hay año escolar activo', data: [] };
      }

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: {
          isSpecialGroup: true,
          schoolYearId: activeSchoolYear.id,
          status: true,
        },
        include: {
          levelSubject: { include: { subject: true, highSchoolLevel: true } },
          employee: { include: { user: { include: { person: true } } } },
          teachingGroupSchedules: true,
        },
      });

      const schedules = teachingGroups.flatMap((tg) =>
        tg.teachingGroupSchedules.map((tgs) => ({
          id: tgs.id,
          teachingGroupId: tg.id,
          subject: tg.levelSubject.subject.subject,
          subjectCode: tg.levelSubject.subject.code,
          teacherName: tg.employee
            ? `${tg.employee.user.person.firstNames} ${tg.employee.user.person.lastNames}`
            : 'Sin asignar',
          level: tg.levelSubject.highSchoolLevel.level,
          groupName: tg.groupName,
          isSpecialGroup: tg.isSpecialGroup,
          dayOfWeek: tgs.dayOfWeek,
          hour: tgs.hour,
          order: tgs.order,
          classroom: tgs.classroom,
          isRecess: false,
        })),
      );

      return { success: true, message: 'OK', data: schedules };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async assignAllCRPSchedule(dayOfWeek: number, hour: number, order: number, classroom?: string) {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
      });
      if (!activeSchoolYear) {
        return { success: false, message: 'No hay año escolar activo', data: null };
      }

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: {
          isSpecialGroup: true,
          sectionId: null,
          schoolYearId: activeSchoolYear.id,
          status: true,
        },
      });

      if (!teachingGroups.length) {
        return { success: false, message: 'No se encontraron CRPs activos', data: null };
      }

      const results: { teachingGroupId: number; groupName: string; success: boolean; message: string }[] = [];

      for (const tg of teachingGroups) {
        const existing = await this.prisma.teachingGroupSchedule.findUnique({
          where: { teachingGroupId: tg.id },
        });
        if (existing) {
          results.push({ teachingGroupId: tg.id, groupName: tg.groupName ?? '', success: false, message: 'Ya tiene este horario' });
          continue;
        }

        const conflictingTeacher = await this.prisma.teachingGroupSchedule.findFirst({
          where: {
            dayOfWeek,
            hour,
            teachingGroup: {
              teacherId: tg.teacherId,
              id: { not: tg.id },
              status: true,
            },
          },
        });
        if (conflictingTeacher) {
          results.push({ teachingGroupId: tg.id, groupName: tg.groupName ?? '', success: false, message: 'Docente con conflicto' });
          continue;
        }

        await this.prisma.teachingGroupSchedule.create({
          data: {
            teachingGroupId: tg.id,
            classroom,
            dayOfWeek,
            hour,
            order,
          },
        });
        results.push({ teachingGroupId: tg.id, groupName: tg.groupName ?? '', success: true, message: 'Asignado' });
      }

      const allAssigned = results.every((r) => r.success);
      const noneAssigned = results.every((r) => !r.success);

      if (noneAssigned) {
        return { success: false, message: 'Ningún CRP pudo ser asignado (conflictos)', data: results };
      }

      return {
        success: allAssigned,
        message: allAssigned
          ? 'Todos los CRPs asignados al horario'
          : 'CRPs asignados parcialmente (algunos tenían conflictos)',
        data: results,
      };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }
}
