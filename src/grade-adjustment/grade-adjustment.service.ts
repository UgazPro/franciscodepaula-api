import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { badResponse } from '@/utilities/base.dto';
import { CreateGradeAdjustmentDTO } from './grade-adjustment.dto';

export interface SabanaSubject {
  levelSubjectId: number;
  subjectCode: string;
  subjectName: string;
  isSpecialGroup: boolean;
  teachingGroupId: number;
}

export interface SabanaStudentSubject {
  levelSubjectId: number;
  periodGrade: number | null;
  currentAdjustment: number | null;
  adjustmentId: number | null;
  teachingGroupId: number;
  /**
   * Only on `/boletin/definitivas`: the adjusted grade of every period,
   * keyed by period id, so the client can print M1/M2/M3 alongside the DF.
   */
  gradesByPeriod?: Record<number, number | null>;
}

export interface SabanaStudent {
  studentId: number;
  studentName: string;
  identification: string;
  subjects: SabanaStudentSubject[];
}

export interface SabanaSection {
  sectionId: number;
  level: string;
  section: string;
  label: string;
  studentCount: number;
  maleCount: number;
  femaleCount: number;
  sectionAverage: number | null;
  subjects: SabanaSubject[];
  students: SabanaStudent[];
}

@Injectable()
export class GradeAdjustmentService {
  constructor(private prisma: PrismaService) {}

  async getSabana(periodId: number) {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
        include: { periods: true },
      });
      if (!activeSchoolYear) {
        badResponse.message = 'No hay un año escolar activo.';
        return badResponse;
      }

      const period = await this.prisma.period.findUnique({
        where: { id: periodId },
      });
      if (!period || period.schoolYearId !== activeSchoolYear.id) {
        badResponse.message = 'Período no válido para el año escolar activo.';
        return badResponse;
      }

      const sections = await this.prisma.section.findMany({
        where: { schoolYearId: activeSchoolYear.id },
        include: {
          highSchoolLevel: true,
          enrollments: {
            where: { status: true },
            include: {
              student: {
                include: { person: true },
              },
            },
          },
        },
        orderBy: { id: 'asc' },
      });

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: {
          schoolYearId: activeSchoolYear.id,
          status: true,
        },
        include: {
          levelSubject: {
            include: {
              subject: true,
              highSchoolLevel: true,
            },
          },
          section: true,
        },
      });

      const evaluations = await this.prisma.evaluation.findMany({
        where: { periodId },
        include: { teachingGroup: true },
      });

      const evaluationsByTG = new Map<number, typeof evaluations>();
      for (const ev of evaluations) {
        const list = evaluationsByTG.get(ev.teachingGroupId) ?? [];
        list.push(ev);
        evaluationsByTG.set(ev.teachingGroupId, list);
      }

      const allEvalIds = evaluations.map((e) => e.id);
      const allStudentIds = sections.flatMap((s) =>
        s.enrollments.map((e) => e.student.id),
      );

      const gradeRecords =
        allEvalIds.length > 0 && allStudentIds.length > 0
          ? await this.prisma.gradeRecord.findMany({
              where: {
                evaluationId: { in: allEvalIds },
                studentId: { in: allStudentIds },
              },
            })
          : [];

      const gradesByStudentEval = new Map<string, number | null>();
      for (const gr of gradeRecords) {
        gradesByStudentEval.set(`${gr.studentId}-${gr.evaluationId}`, gr.score != null ? Number(gr.score) : null);
      }

      const existingAdjustments = await this.prisma.gradeAdjustment.findMany({
        where: {
          periodId,
          studentId: { in: allStudentIds },
        },
      });

      const adjustmentMap = new Map<
        string,
        { id: number; adjustment: number }
      >();
      for (const adj of existingAdjustments) {
        adjustmentMap.set(`${adj.studentId}-${adj.teachingGroupId}`, {
          id: adj.id,
          adjustment: adj.adjustment,
        });
      }

      const sectionsByLevelSection = new Map<
        string,
        {
          sectionId: number;
          level: string;
          section: string;
          label: string;
          studentCount: number;
          maleCount: number;
          femaleCount: number;
          subjectsMap: Map<number, SabanaSubject>;
          studentsMap: Map<number, SabanaStudent>;
        }
      >();

      for (const sec of sections) {
        const levelName = sec.highSchoolLevel.level;
        const sectionName = sec.section;
        const key = `${sec.highSchoolLevelId}-${sec.id}`;

        const subjectsMap = new Map<number, SabanaSubject>();
        const studentsMap = new Map<number, SabanaStudent>();
        let maleCount = 0;
        let femaleCount = 0;

        for (const enroll of sec.enrollments) {
          const student = enroll.student;
          const person = student.person;
          const fullName = `${person.firstNames} ${person.lastNames}`;
          if (person.gender === 'Masculino') maleCount++;
          else if (person.gender === 'Femenino') femaleCount++;
          studentsMap.set(student.id, {
            studentId: student.id,
            studentName: fullName,
            identification: person.identificationNumber,
            subjects: [],
          });
        }

        sectionsByLevelSection.set(key, {
          sectionId: sec.id,
          level: levelName,
          section: sectionName,
          label: `${levelName} ${sectionName}`,
          studentCount: sec.enrollments.length,
          maleCount,
          femaleCount,
          subjectsMap,
          studentsMap,
        });
      }

      for (const tg of teachingGroups) {
        const ls = tg.levelSubject;
        const subjectCode =
          ls.subject.code ?? ls.subject.subject.slice(0, 3).toUpperCase();
        const subjectName = ls.subject.subject;
        const isSpecialGroup = tg.isSpecialGroup;

        const key = `${tg.levelSubject.highSchoolLevelId}-${tg.sectionId ?? 0}`;
        const sectionData = sectionsByLevelSection.get(key);
        if (!sectionData) continue;

        if (!sectionData.subjectsMap.has(ls.id)) {
          sectionData.subjectsMap.set(ls.id, {
            levelSubjectId: ls.id,
            subjectCode,
            subjectName,
            isSpecialGroup,
            teachingGroupId: tg.id,
          });
        }

        const evals = evaluationsByTG.get(tg.id) ?? [];
        const totalPercentage = evals.reduce(
          (sum, e) => sum + Number(e.percentage),
          0,
        );
        if (totalPercentage === 0) continue;

        for (const student of sectionData.studentsMap.values()) {
          let weightedSum = 0;
          let hasAnyGrade = false;

          for (const ev of evals) {
            const score = gradesByStudentEval.get(`${student.studentId}-${ev.id}`);
            if (score === null || score === undefined) continue;
            weightedSum += (score * Number(ev.percentage)) / totalPercentage;
            hasAnyGrade = true;
          }

          const existingAdj = adjustmentMap.get(
            `${student.studentId}-${tg.id}`,
          );
          const rawGrade = hasAnyGrade ? Math.round(weightedSum) : null;
          const adjustedGrade = rawGrade !== null
            ? Math.min(20, rawGrade + (existingAdj?.adjustment ?? 0))
            : null;
          student.subjects.push({
            levelSubjectId: ls.id,
            periodGrade: adjustedGrade,
            currentAdjustment: existingAdj?.adjustment ?? null,
            adjustmentId: existingAdj?.id ?? null,
            teachingGroupId: tg.id,
          });
        }
      }

      const result: SabanaSection[] = [];
      for (const secData of sectionsByLevelSection.values()) {
        const subjects = Array.from(secData.subjectsMap.values());
        const students = Array.from(secData.studentsMap.values()).sort((a, b) =>
          a.studentName.localeCompare(b.studentName, 'es', {
            sensitivity: 'base',
          }),
        );

        const nonSpecialSubjects = subjects.filter((s) => !s.isSpecialGroup);
        const nonSpecialIds = new Set(
          nonSpecialSubjects.map((s) => s.levelSubjectId),
        );
        const studentAverages: number[] = [];
        for (const student of students) {
          const grades = student.subjects.filter(
            (s) =>
              nonSpecialIds.has(s.levelSubjectId) && s.periodGrade !== null,
          );
          if (grades.length > 0) {
            const avg = Math.min(20, Math.round(
              grades.reduce((sum, s) => sum + (s.periodGrade ?? 0), 0) / grades.length,
            ));
            studentAverages.push(avg);
          }
        }
        const sectionAverage =
          studentAverages.length > 0
            ? Math.min(20, Math.round(
                studentAverages.reduce((s, a) => s + a, 0) /
                  studentAverages.length,
              ))
            : null;

        result.push({
          sectionId: secData.sectionId,
          level: secData.level,
          section: secData.section,
          label: secData.label,
          studentCount: secData.studentCount,
          maleCount: secData.maleCount,
          femaleCount: secData.femaleCount,
          sectionAverage,
          subjects,
          students,
        });
      }

      return { success: true, data: { sections: result } };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async getBoletinEstudiante(studentId: number, periodId: number) {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
        include: { periods: { orderBy: { id: 'asc' } } },
      });
      if (!activeSchoolYear) {
        badResponse.message = 'No hay un año escolar activo.';
        return badResponse;
      }

      const periods = activeSchoolYear.periods;
      const periodIndex = periods.findIndex((p) => p.id === periodId);
      if (periodIndex === -1) {
        badResponse.message = 'Período no válido para el año escolar activo.';
        return badResponse;
      }
      const periodIds = periods.map((p) => p.id);

      const enrollment = await this.prisma.studentEnrollment.findFirst({
        where: {
          studentId,
          schoolYearId: activeSchoolYear.id,
          status: true,
        },
        include: {
          student: { include: { person: true } },
          section: {
            include: {
              highSchoolLevel: true,
              enrollments: {
                where: { status: true },
                include: { student: { include: { person: true } } },
              },
            },
          },
        },
      });
      if (!enrollment) {
        badResponse.message = 'El estudiante no tiene matrícula activa.';
        return badResponse;
      }

      const section = enrollment.section;
      const sectionStudentIds = section.enrollments.map((e) => e.student.id);

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: {
          schoolYearId: activeSchoolYear.id,
          sectionId: section.id,
          status: true,
        },
        include: {
          levelSubject: { include: { subject: true, highSchoolLevel: true } },
        },
      });
      if (teachingGroups.length === 0) {
        badResponse.message = 'La sección no tiene materias asignadas.';
        return badResponse;
      }

      const evaluations = await this.prisma.evaluation.findMany({
        where: {
          teachingGroupId: { in: teachingGroups.map((t) => t.id) },
          periodId: { in: periodIds },
        },
      });

      const evalsByTGPeriod = new Map<string, typeof evaluations>();
      for (const ev of evaluations) {
        const key = `${ev.teachingGroupId}-${ev.periodId}`;
        const list = evalsByTGPeriod.get(key) ?? [];
        list.push(ev);
        evalsByTGPeriod.set(key, list);
      }

      const allEvalIds = evaluations.map((e) => e.id);
      const gradeRecords =
        allEvalIds.length > 0
          ? await this.prisma.gradeRecord.findMany({
              where: {
                studentId: { in: sectionStudentIds },
                evaluationId: { in: allEvalIds },
              },
            })
          : [];

      const scoreByStudentEval = new Map<string, number | null>();
      for (const gr of gradeRecords) {
        scoreByStudentEval.set(
          `${gr.studentId}-${gr.evaluationId}`,
          gr.score != null ? Number(gr.score) : null,
        );
      }

      const adjustments = await this.prisma.gradeAdjustment.findMany({
        where: {
          studentId: { in: sectionStudentIds },
          periodId: { in: periodIds },
        },
      });

      const adjustmentByStudentTGPeriod = new Map<string, number>();
      for (const adj of adjustments) {
        adjustmentByStudentTGPeriod.set(
          `${adj.studentId}-${adj.teachingGroupId}-${adj.periodId}`,
          adj.adjustment,
        );
      }

      // Weighted grade for a student in a teaching group within a period.
      // Mirrors getSabana: denominator is the total of all evaluation
      // percentages, so a missing evaluation lowers the grade.
      const rawGrade = (
        sId: number,
        tgId: number,
        pId: number,
      ): number | null => {
        const evals = evalsByTGPeriod.get(`${tgId}-${pId}`) ?? [];
        const totalPercentage = evals.reduce(
          (sum, e) => sum + Number(e.percentage),
          0,
        );
        if (totalPercentage === 0) return null;

        let weightedSum = 0;
        let hasAnyGrade = false;
        for (const ev of evals) {
          const score = scoreByStudentEval.get(`${sId}-${ev.id}`);
          if (score === null || score === undefined) continue;
          weightedSum += (score * Number(ev.percentage)) / totalPercentage;
          hasAnyGrade = true;
        }
        return hasAnyGrade ? Math.round(weightedSum) : null;
      };

      const definitiveGrade = (
        sId: number,
        tgId: number,
        pId: number,
      ): number | null => {
        const raw = rawGrade(sId, tgId, pId);
        if (raw === null) return null;
        const adj =
          adjustmentByStudentTGPeriod.get(`${sId}-${tgId}-${pId}`) ?? 0;
        return Math.min(20, raw + adj);
      };

      // Only keep the first teaching group per LevelSubject, mirroring
      // how getSabana dedupes subjects. Special groups (ROB, MUS, OV)
      // are included: a boleta covers every area of formation.
      const uniqueGroups = new Map<number, (typeof teachingGroups)[number]>();
      for (const tg of teachingGroups) {
        if (!uniqueGroups.has(tg.levelSubject.id)) {
          uniqueGroups.set(tg.levelSubject.id, tg);
        }
      }

      const subjects = Array.from(uniqueGroups.values()).map((tg) => {
        const ls = tg.levelSubject;
        const previousGrade = rawGrade(studentId, tg.id, periodId);
        const additionalPoints =
          adjustmentByStudentTGPeriod.get(`${studentId}-${tg.id}-${periodId}`) ??
          0;

        const gradesByPeriod: Record<number, number | null> = {};
        for (const p of periods) {
          gradesByPeriod[p.id] = definitiveGrade(studentId, tg.id, p.id);
        }

        // Per-subject section average for the selected period
        const sectionGrades: number[] = [];
        for (const sId of sectionStudentIds) {
          const g = definitiveGrade(sId, tg.id, periodId);
          if (g !== null) sectionGrades.push(g);
        }
        const sectionAverage =
          sectionGrades.length > 0
            ? Math.min(
                20,
                Math.round(
                  sectionGrades.reduce((s, g) => s + g, 0) / sectionGrades.length,
                ),
              )
            : null;

        return {
          levelSubjectId: ls.id,
          subjectCode:
            ls.subject.code ?? ls.subject.subject.slice(0, 3).toUpperCase(),
          subjectName: ls.subject.subject,
          previousGrade,
          additionalPoints,
          periodDefinitive: definitiveGrade(studentId, tg.id, periodId),
          gradesByPeriod,
          sectionAverage,
          absences: null as number | null,
        };
      });

      const definitiveForStudent = subjects
        .map((s) => s.periodDefinitive)
        .filter((g): g is number => g !== null);
      const generalAverage =
        definitiveForStudent.length > 0
          ? Math.min(
              20,
              Math.round(
                definitiveForStudent.reduce((s, g) => s + g, 0) /
                  definitiveForStudent.length,
              ),
            )
          : null;

      const person = enrollment.student.person;

      return {
        success: true,
        data: {
          schoolYearName: activeSchoolYear.name,
          periodId,
          momentIndex: periodIndex,
          periods: periods.map((p) => ({ id: p.id, period: p.period })),
          student: {
            studentId: enrollment.student.id,
            firstNames: person.firstNames,
            lastNames: person.lastNames,
            identification: person.identificationNumber,
            profilePhoto: person.profilePhoto ?? null,
          },
          section: {
            sectionId: section.id,
            level: section.highSchoolLevel.level,
            section: section.section,
            label: `${section.highSchoolLevel.level} ${section.section}`,
          },
          subjects,
          generalAverage,
        },
      };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async getBoletinDefinitivas() {
    try {
      const activeSchoolYear = await this.prisma.schoolYear.findFirst({
        where: { isActive: true },
        include: { periods: { orderBy: { id: 'asc' } } },
      });
      if (!activeSchoolYear) {
        badResponse.message = 'No hay un año escolar activo.';
        return badResponse;
      }

      const periods = activeSchoolYear.periods;
      if (periods.length === 0) {
        badResponse.message = 'No hay períodos definidos.';
        return badResponse;
      }

      const sections = await this.prisma.section.findMany({
        where: { schoolYearId: activeSchoolYear.id },
        include: {
          highSchoolLevel: true,
          enrollments: {
            where: { status: true },
            include: { student: { include: { person: true } } },
          },
        },
        orderBy: { id: 'asc' },
      });

      const teachingGroups = await this.prisma.teachingGroup.findMany({
        where: { schoolYearId: activeSchoolYear.id, status: true },
        include: {
          levelSubject: { include: { subject: true, highSchoolLevel: true } },
          section: true,
        },
      });

      const allPeriodIds = periods.map((p) => p.id);

      const allEvaluations = await this.prisma.evaluation.findMany({
        where: { periodId: { in: allPeriodIds } },
        include: { teachingGroup: true },
      });

      const evalsByTGPeriod = new Map<string, typeof allEvaluations>();
      for (const ev of allEvaluations) {
        const key = `${ev.teachingGroupId}-${ev.periodId}`;
        const list = evalsByTGPeriod.get(key) ?? [];
        list.push(ev);
        evalsByTGPeriod.set(key, list);
      }

      const allStudentIds = sections.flatMap((s) =>
        s.enrollments.map((e) => e.student.id),
      );

      const allGradeRecords =
        allStudentIds.length > 0
          ? await this.prisma.gradeRecord.findMany({
              where: {
                studentId: { in: allStudentIds },
                evaluation: { periodId: { in: allPeriodIds } },
              },
              include: { evaluation: true },
            })
          : [];

      const gradesByStudentEvalPeriod = new Map<string, number | null>();
      for (const gr of allGradeRecords) {
        const key = `${gr.studentId}-${gr.evaluationId}-${gr.evaluation.periodId}`;
        gradesByStudentEvalPeriod.set(key, gr.score != null ? Number(gr.score) : null);
      }

      const allAdjustments = await this.prisma.gradeAdjustment.findMany({
        where: {
          periodId: { in: allPeriodIds },
          studentId: { in: allStudentIds },
        },
      });

      const adjByStudentTGPeriod = new Map<string, { id: number; adjustment: number }>();
      for (const adj of allAdjustments) {
        const key = `${adj.studentId}-${adj.teachingGroupId}-${adj.periodId}`;
        adjByStudentTGPeriod.set(key, { id: adj.id, adjustment: adj.adjustment });
      }

      const periodGradesByStudentTG = new Map<string, Record<number, number>>();

      for (const tg of teachingGroups) {
        for (const period of periods) {
          const evals = evalsByTGPeriod.get(`${tg.id}-${period.id}`) ?? [];
          const totalPercentage = evals.reduce((sum, e) => sum + Number(e.percentage), 0);
          if (totalPercentage === 0) continue;

          for (const sec of sections) {
            if (tg.sectionId !== sec.id) continue;

            for (const enroll of sec.enrollments) {
              const studentId = enroll.student.id;
              let weightedSum = 0;
              let hasAnyGrade = false;

              for (const ev of evals) {
                const score = gradesByStudentEvalPeriod.get(`${studentId}-${ev.id}-${period.id}`);
                if (score === null || score === undefined) continue;
                weightedSum += (score * Number(ev.percentage)) / totalPercentage;
                hasAnyGrade = true;
              }

                if (hasAnyGrade) {
                  const adj = adjByStudentTGPeriod.get(`${studentId}-${tg.id}-${period.id}`);
                  const rawPeriodGrade = Math.round(weightedSum);
                  const adjustedPeriodGrade = Math.min(20, rawPeriodGrade + (adj?.adjustment ?? 0));
                  const key = `${studentId}-${tg.levelSubjectId}`;
                  const byPeriod = periodGradesByStudentTG.get(key) ?? {};
                  byPeriod[period.id] = adjustedPeriodGrade;
                  periodGradesByStudentTG.set(key, byPeriod);
                }
            }
          }
        }
      }

      const sectionsByLevelSection = new Map<string, {
        sectionId: number; level: string; section: string; label: string;
        studentCount: number; maleCount: number; femaleCount: number;
        subjectsMap: Map<number, SabanaSubject>;
        studentsMap: Map<number, SabanaStudent>;
      }>();

      for (const sec of sections) {
        const key = `${sec.highSchoolLevelId}-${sec.id}`;
        const subjectsMap = new Map<number, SabanaSubject>();
        const studentsMap = new Map<number, SabanaStudent>();
        let maleCount = 0;
        let femaleCount = 0;

        for (const enroll of sec.enrollments) {
          const person = enroll.student.person;
          if (person.gender === 'Masculino') maleCount++;
          else if (person.gender === 'Femenino') femaleCount++;
          studentsMap.set(enroll.student.id, {
            studentId: enroll.student.id,
            studentName: `${person.firstNames} ${person.lastNames}`,
            identification: person.identificationNumber,
            subjects: [],
          });
        }

        sectionsByLevelSection.set(key, {
          sectionId: sec.id,
          level: sec.highSchoolLevel.level,
          section: sec.section,
          label: `${sec.highSchoolLevel.level} ${sec.section}`,
          studentCount: sec.enrollments.length,
          maleCount,
          femaleCount,
          subjectsMap,
          studentsMap,
        });
      }

      for (const tg of teachingGroups) {
        const ls = tg.levelSubject;
        const subjectCode = ls.subject.code ?? ls.subject.subject.slice(0, 3).toUpperCase();
        const key = `${tg.levelSubject.highSchoolLevelId}-${tg.sectionId ?? 0}`;
        const sectionData = sectionsByLevelSection.get(key);
        if (!sectionData) continue;

        if (!sectionData.subjectsMap.has(ls.id)) {
          sectionData.subjectsMap.set(ls.id, {
            levelSubjectId: ls.id,
            subjectCode,
            subjectName: ls.subject.subject,
            isSpecialGroup: tg.isSpecialGroup,
            teachingGroupId: tg.id,
          });
        }

        for (const student of sectionData.studentsMap.values()) {
          // A level subject taught through parallel groups yields one column.
          if (student.subjects.some((s) => s.levelSubjectId === ls.id)) continue;

          const gradeKey = `${student.studentId}-${ls.id}`;
          const byPeriod = periodGradesByStudentTG.get(gradeKey) ?? {};
          const hasAny = periods.some((p) => byPeriod[p.id] !== undefined);

          // A period without a grade weighs zero: the definitive is always
          // the sum of every moment divided by the number of periods, so a
          // report card with only one moment rated can never read as final.
          const definitive = hasAny
            ? Math.min(
                20,
                Math.round(
                  periods.reduce((sum, p) => sum + (byPeriod[p.id] ?? 0), 0) /
                    periods.length,
                ),
              )
            : null;

          const gradesByPeriod: Record<number, number | null> = {};
          for (const p of periods) gradesByPeriod[p.id] = byPeriod[p.id] ?? null;

          student.subjects.push({
            levelSubjectId: ls.id,
            periodGrade: definitive,
            currentAdjustment: null,
            adjustmentId: null,
            teachingGroupId: tg.id,
            gradesByPeriod,
          });
        }
      }

      const result: SabanaSection[] = [];
      for (const secData of sectionsByLevelSection.values()) {
        const subjects = Array.from(secData.subjectsMap.values());
        const students = Array.from(secData.studentsMap.values()).sort((a, b) =>
          a.studentName.localeCompare(b.studentName, 'es', { sensitivity: 'base' }),
        );

        const nonSpecialIds = new Set(subjects.filter((s) => !s.isSpecialGroup).map((s) => s.levelSubjectId));
        const studentAverages: number[] = [];
        for (const student of students) {
          const grades = student.subjects.filter((s) => nonSpecialIds.has(s.levelSubjectId) && s.periodGrade !== null);
          if (grades.length > 0) {
            const avg = Math.min(20, Math.round(grades.reduce((sum, s) => sum + (s.periodGrade ?? 0), 0) / grades.length));
            studentAverages.push(avg);
          }
        }

        result.push({
          sectionId: secData.sectionId,
          level: secData.level,
          section: secData.section,
          label: secData.label,
          studentCount: secData.studentCount,
          maleCount: secData.maleCount,
          femaleCount: secData.femaleCount,
          sectionAverage: studentAverages.length > 0
            ? Math.min(20, Math.round(studentAverages.reduce((s, a) => s + a, 0) / studentAverages.length))
            : null,
          subjects,
          students,
        });
      }

      return { success: true, data: { sections: result } };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }

  async createAdjustments(data: CreateGradeAdjustmentDTO) {
    try {
      // Validate max 2 subjects per student per period
      const studentPeriodGroups = new Map<string, Set<number>>();
      for (const adj of data.adjustments) {
        const key = `${adj.studentId}-${adj.periodId}`;
        if (!studentPeriodGroups.has(key)) {
          studentPeriodGroups.set(key, new Set());
        }
        studentPeriodGroups.get(key)!.add(adj.teachingGroupId);
      }

      for (const [key, newTeachingGroupIds] of studentPeriodGroups) {
        const [studentIdStr, periodIdStr] = key.split('-');
        const studentId = Number(studentIdStr);
        const periodId = Number(periodIdStr);

        const existingCount = await this.prisma.gradeAdjustment.count({
          where: { studentId, periodId },
        });

        // Count new unique subjects not already existing
        const existingAdjustments = await this.prisma.gradeAdjustment.findMany({
          where: { studentId, periodId },
          select: { teachingGroupId: true },
        });
        const existingTGIds = new Set(
          existingAdjustments.map((a) => a.teachingGroupId),
        );
        const newUniqueCount = Array.from(newTeachingGroupIds).filter(
          (tgId) => !existingTGIds.has(tgId),
        ).length;

        if (existingCount + newUniqueCount > 2) {
          badResponse.message = `El estudiante tiene ${existingCount} materia(s) con ajuste. Máximo 2 por lapso.`;
          return badResponse;
        }
      }

      const operations = data.adjustments.map((adj) =>
        this.prisma.gradeAdjustment.upsert({
          where: {
            studentId_teachingGroupId_periodId: {
              studentId: adj.studentId,
              teachingGroupId: adj.teachingGroupId,
              periodId: adj.periodId,
            },
          },
          update: {
            adjustment: adj.adjustment,
            reason: adj.reason ?? null,
            approvedBy: adj.createdBy ?? null,
          },
          create: {
            studentId: adj.studentId,
            teachingGroupId: adj.teachingGroupId,
            periodId: adj.periodId,
            adjustment: adj.adjustment,
            reason: adj.reason ?? null,
            approvedBy: adj.createdBy ?? null,
          },
        }),
      );

      const result = await this.prisma.$transaction(operations);

      return {
        success: true,
        message: `${result.length} ajuste(s) guardado(s)`,
      };
    } catch (error) {
      badResponse.message = String(error);
      return badResponse;
    }
  }
}
