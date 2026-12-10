import { eq } from 'drizzle-orm';
import { db, type DbExecutor, type DbTransaction } from '../lib/db.js';
import { conflict, notFound } from '../lib/errors.js';
import { computeAttainment, type EngineInput, type EngineOutput } from './attainment/engine.js';
import { ENGINE_VERSION, resolvePolicy, type AttainmentPolicy } from './attainment/policy.js';
import {
  attainmentPolicies,
  attainmentRuns,
  cloAttainment,
  courseOfferings,
  ploAttainment,
} from '../db/schema.js';

export async function resolveActivePolicy(policyId?: string, executor: DbExecutor = db) {
  const policy = policyId
    ? await executor.query.attainmentPolicies.findFirst({ where: eq(attainmentPolicies.id, policyId) })
    : await executor.query.attainmentPolicies.findFirst({ where: eq(attainmentPolicies.isActive, true) });
  if (!policy) throw notFound('Attainment policy');
  return { ...policy, parsedConfig: resolvePolicy(policy.config) };
}

interface BuildOptions {
  includeUnpublishedResults?: boolean;
  onlyStudentProfileId?: string;
  policy: AttainmentPolicy;
}

/**
 * Loads the complete evidence graph for an offering. Every persisted grade is
 * current evidence; only assessments that were published carry academic
 * evidence. `includeUnpublishedResults` is used exclusively for staff
 * computation, never for a student-facing response.
 */
export async function buildOfferingInput(
  offeringId: string,
  options: BuildOptions,
  executor: DbExecutor = db,
) {
  const offering = await executor.query.courseOfferings.findFirst({
    where: eq(courseOfferings.id, offeringId),
    with: {
      course: { columns: { id: true, code: true, title: true, programId: true }, with: { program: { columns: { id: true, code: true, name: true } } } },
      semester: { columns: { id: true, name: true } },
      enrollments: {
        where: (enrollment, { and, eq, inArray }) => and(
          inArray(enrollment.status, ['ENROLLED', 'COMPLETED']),
          ...(options.onlyStudentProfileId ? [eq(enrollment.studentId, options.onlyStudentProfileId)] : []),
        ),
        with: {
          student: {
            with: { user: { columns: { id: true, name: true, email: true, isActive: true } } },
          },
        },
      },
    },
  });
  if (!offering) throw notFound('Course offering');

  const courseClos = await executor.query.clos.findMany({
    where: (clo, { and, eq }) => and(
      eq(clo.courseId, offering.courseId),
      ...(options.policy.includeUnapprovedClos ? [] : [eq(clo.approvalStatus, 'APPROVED')]),
    ),
    with: {
      cloPloMappings: true,
      cloMeasurementCriteria: {
        where: (criterion, { isNull }) => isNull(criterion.supersededAt),
        orderBy: (criterion, { asc }) => [asc(criterion.position)],
      },
    },
    orderBy: (clo, { asc }) => [asc(clo.code)],
  });

  const programOutcomes = await executor.query.plos.findMany({
    where: (plo, { and, eq }) => and(eq(plo.programId, offering.course.programId), eq(plo.isActive, true)),
    orderBy: (plo, { asc }) => [asc(plo.code)],
  });

  const offeringAssessments = await executor.query.assessments.findMany({
    where: (assessment, { and, eq, inArray, isNotNull }) => and(
      eq(assessment.offeringId, offeringId),
      inArray(assessment.status, ['PUBLISHED', 'CLOSED']),
      ...(options.includeUnpublishedResults ? [] : [isNotNull(assessment.resultsPublishedAt)]),
    ),
    with: {
      assessmentItems: { with: { cloMappings: true }, orderBy: (item, { asc }) => [asc(item.position)] },
      submissions: {
        with: { grades: true },
        ...(options.onlyStudentProfileId
          ? { where: (submission, { eq }) => eq(submission.studentId, options.onlyStudentProfileId!) }
          : {}),
      },
    },
    orderBy: (assessment, { asc }) => [asc(assessment.createdAt)],
  });

  const publishedCloIds = new Set(courseClos.map((clo) => clo.id));
  const items = offeringAssessments.flatMap((assessment) =>
    assessment.assessmentItems.map((item) => ({
      id: item.id,
      maxMarks: Number(item.maxMarks),
      cloMappings: item.cloMappings
        .filter((mapping) => publishedCloIds.has(mapping.cloId))
        .map((mapping) => ({ cloId: mapping.cloId, weight: Number(mapping.weight) })),
    }))
  );

  const students = offering.enrollments
    .map((enrollment) => {
      const grades = offeringAssessments.flatMap((assessment) => {
        const submission = assessment.submissions.find((entry) => entry.studentId === enrollment.studentId);
        if (!submission) return [];
        return submission.grades
          .filter((grade) => items.some((item) => item.id === grade.itemId))
          .map((grade) => ({
            itemId: grade.itemId,
            marks: Number(grade.marks),
            state: grade.state,
          }));
      });
      return {
        id: enrollment.studentId,
        name: enrollment.student.user.name,
        rollNo: enrollment.student.rollNo,
        grades,
      };
    })
    .sort((a, b) => a.rollNo.localeCompare(b.rollNo));

  const input: EngineInput = {
    clos: courseClos.map((clo) => ({
      id: clo.id,
      code: clo.code,
      masteryThreshold: Number(clo.masteryThreshold),
      ploMappings: clo.cloPloMappings.map((mapping) => ({ ploId: mapping.ploId, weight: mapping.weight })),
      measurementCriteria: clo.cloMeasurementCriteria.map((criterion) => ({
        id: criterion.id,
        statement: criterion.statement,
        weight: criterion.weight,
      })),
    })),
    plos: programOutcomes.map((plo) => ({
      id: plo.id,
      code: plo.code,
      targetAttainment: Number(plo.targetAttainment),
    })),
    items,
    students,
    policy: options.policy,
  };

  return {
    input,
    offering,
    clos: courseClos,
    plos: programOutcomes,
    assessmentCount: offeringAssessments.length,
    gradeCount: students.reduce((sum, student) => sum + student.grades.length, 0),
    studentCount: students.length,
  };
}

export async function computeOfferingAttainment(
  offeringId: string,
  options: BuildOptions & { persist: boolean; computedById?: string; policyId?: string; reportingPeriod?: string | null },
  transaction?: DbTransaction,
) {
  const resolved = options.policyId ? await resolveActivePolicy(options.policyId, transaction) : null;
  const policy = resolved?.parsedConfig ?? options.policy;
  const evidence = await buildOfferingInput(offeringId, { ...options, policy }, transaction);

  let output: EngineOutput;
  try {
    output = computeAttainment(evidence.input);
  } catch (error) {
    throw conflict(error instanceof Error ? error.message : 'Attainment evidence is invalid');
  }

  if (!options.persist) {
    return { output, evidence, policy, policyMeta: resolved };
  }

  if (!resolved) throw notFound('Attainment policy');

  const reportingPeriod =
    options.reportingPeriod?.trim() || evidence.offering.reportingPeriod || evidence.offering.semester.name;

  const persistRun = async (tx: DbTransaction) => {
    const [created] = await tx.insert(attainmentRuns).values({
        offeringId,
        policyId: resolved.id,
        engineVersion: ENGINE_VERSION,
        policyVersion: resolved.version,
        policySnapshot: policy as never,
        reportingPeriod,
        computedById: options.computedById ?? null,
        notes: `Evidence: ${evidence.assessmentCount} published assessment(s), ${evidence.gradeCount} grade record(s), ${evidence.studentCount} enrolled student(s).`,
      }).returning();
    if (output.cloResults.length) {
      await tx.insert(cloAttainment).values(output.cloResults.map((result) => ({
          runId: created.id,
          cloId: result.cloId,
          cohortSize: result.cohortSize,
          eligibleCount: result.eligibleCount,
          attainedCount: result.attainedCount,
          meanScore: result.meanScore,
          attainmentPct: result.attainmentPct,
          targetPct: result.targetPct,
          status: result.status,
          missingEvidenceCount: result.missingEvidenceCount,
          evidenceJson: {
            ...result.evidence,
            // Store the per-student score used by this run alongside the
            // cohort evidence. This makes roster mastery traceable to the
            // immutable run instead of recalculating against newer marks.
            studentScores: output.studentScores
              .filter((score) => score.cloId === result.cloId)
              .map((score) => ({
                studentId: score.studentId,
                score: score.score,
                evidenceWeight: score.evidenceWeight,
                mastered: score.mastered,
              })),
          },
        })));
    }
    if (output.ploResults.length) {
      await tx.insert(ploAttainment).values(output.ploResults.map((result) => ({
          runId: created.id,
          ploId: result.ploId,
          attainmentPct: result.attainmentPct,
          targetPct: result.targetPct,
          status: result.status,
          contributingClos: result.contributingClos,
          weightedCohort: result.weightedCohort,
          evidenceJson: result.evidence,
        })));
    }
    return created;
  };
  const run = transaction ? await persistRun(transaction) : await db.transaction(persistRun);

  return { run, policy, policyMeta: resolved, evidence, output };
}

export async function freezeRun(runId: string, userId: string) {
  const run = await db.query.attainmentRuns.findFirst({ where: eq(attainmentRuns.id, runId) });
  if (!run) throw notFound('Attainment run');
  if (run.isFrozen) throw conflict('This attainment run is already frozen');
  const [frozen] = await db.update(attainmentRuns)
    .set({ isFrozen: true, frozenAt: new Date(), computedById: run.computedById ?? userId })
    .where(eq(attainmentRuns.id, runId)).returning();
  return frozen;
}
