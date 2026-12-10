import { and, eq } from 'drizzle-orm';
import { db } from '../lib/db.js';
import type { CourseOffering, Role } from '../db/schema.js';
import { assessments, courseOfferings, courses, enrollments, studentProfiles, submissions } from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export async function getStudentProfileId(userId: string): Promise<string> {
  const profile = await db.query.studentProfiles.findFirst({
    where: eq(studentProfiles.userId, userId),
    columns: { id: true },
  });
  if (!profile) throw forbidden('No student profile is linked to this account');
  return profile.id;
}

export async function getOfferingForViewer(user: CurrentUser, offeringId: string) {
  const offering = await db.query.courseOfferings.findFirst({
    where: eq(courseOfferings.id, offeringId),
    with: {
      course: {
        columns: { id: true, code: true, title: true, programId: true },
        with: { program: { columns: { id: true, code: true, name: true } } },
      },
      semester: true,
      tutor: { columns: { id: true, name: true, email: true } },
    },
  });
  if (!offering) throw notFound('Course offering');

  if (user.role === 'ADMIN') return offering;
  if (user.role === 'TUTOR') {
    if (offering.tutorId !== user.id) throw forbidden('You are not assigned to this course offering');
    return offering;
  }

  const profileId = await getStudentProfileId(user.id);
  const enrollment = await db.query.enrollments.findFirst({
    where: and(eq(enrollments.studentId, profileId), eq(enrollments.offeringId, offeringId)),
    columns: { status: true },
  });
  if (!enrollment || !['ENROLLED', 'COMPLETED'].includes(enrollment.status)) {
    throw forbidden('You are not enrolled in this course offering');
  }
  return offering;
}

export async function getManagedOffering(user: CurrentUser, offeringId: string) {
  const offering = await db.query.courseOfferings.findFirst({
    where: eq(courseOfferings.id, offeringId),
  });
  if (!offering) throw notFound('Course offering');
  if (user.role === 'ADMIN') return offering;
  if (user.role === 'TUTOR' && offering.tutorId === user.id) return offering;
  throw forbidden('Only the assigned tutor or an administrator may manage this offering');
}

export async function assertCourseAuthor(user: CurrentUser, courseId: string) {
  const course = await db.query.courses.findFirst({
    where: eq(courses.id, courseId),
  });
  if (!course) throw notFound('Course');
  if (user.role === 'ADMIN') return course;
  if (user.role === 'TUTOR') {
    const assignment = await db.query.courseOfferings.findFirst({
      where: and(eq(courseOfferings.courseId, courseId), eq(courseOfferings.tutorId, user.id)),
      columns: { id: true },
    });
    if (assignment) return course;
  }
  throw forbidden('You are not authorized to author outcomes for this course');
}

export type OfferingWithRelations = NonNullable<Awaited<ReturnType<typeof getOfferingForViewer>>>;

export function isOfferingManager(
  user: CurrentUser,
  offering: Pick<CourseOffering, 'tutorId'>
): boolean {
  return user.role === 'ADMIN' || (user.role === 'TUTOR' && offering.tutorId === user.id);
}

export async function assertAssessmentManager(user: CurrentUser, assessmentId: string) {
  const assessment = await db.query.assessments.findFirst({
    where: eq(assessments.id, assessmentId),
    with: { offering: { columns: { id: true, tutorId: true, courseId: true } } },
  });
  if (!assessment) throw notFound('Assessment');
  if (user.role === 'ADMIN') return assessment;
  if (user.role === 'TUTOR' && assessment.offering.tutorId === user.id) return assessment;
  throw forbidden('Only the assigned tutor or an administrator may manage this assessment');
}

export async function assertAssessmentViewer(user: CurrentUser, assessmentId: string) {
  const assessment = await db.query.assessments.findFirst({
    where: eq(assessments.id, assessmentId),
    with: { offering: { columns: { id: true, tutorId: true, courseId: true } } },
  });
  if (!assessment) throw notFound('Assessment');

  if (user.role === 'ADMIN') return assessment;
  if (user.role === 'TUTOR') {
    if (assessment.offering.tutorId !== user.id) throw forbidden();
    return assessment;
  }

  const profileId = await getStudentProfileId(user.id);
  const enrollment = await db.query.enrollments.findFirst({
    where: and(
      eq(enrollments.studentId, profileId),
      eq(enrollments.offeringId, assessment.offering.id),
    ),
    columns: { status: true },
  });
  if (!enrollment || !['ENROLLED', 'COMPLETED'].includes(enrollment.status)) {
    throw forbidden('You are not enrolled in this assessment');
  }
  if (assessment.status === 'DRAFT') throw forbidden('This assessment has not been published');
  return assessment;
}

export async function getSubmissionForViewer(user: CurrentUser, submissionId: string) {
  const submission = await db.query.submissions.findFirst({
    where: eq(submissions.id, submissionId),
    with: {
      assessment: {
        with: {
          assessmentItems: {
            orderBy: (items, { asc }) => [asc(items.position)],
            with: {
              cloMappings: { with: { clo: true } },
              rubricCriteria: { orderBy: (criteria, { asc }) => [asc(criteria.position)] },
            },
          },
          offering: { columns: { id: true, tutorId: true, courseId: true } },
        },
      },
      student: { with: { user: { columns: { id: true, name: true, email: true } } } },
      grades: true,
      criterionGrades: true,
    },
  });
  if (!submission) throw notFound('Submission');
  const result = {
    ...submission,
    assessment: {
      ...submission.assessment,
      items: submission.assessment.assessmentItems,
    },
  };

  if (user.role === 'ADMIN') return result;
  if (user.role === 'TUTOR') {
    if (result.assessment.offering.tutorId !== user.id) throw forbidden();
    return result;
  }
  const profileId = await getStudentProfileId(user.id);
  if (submission.studentId !== profileId) throw forbidden('You may only view your own submission');
  return result;
}
