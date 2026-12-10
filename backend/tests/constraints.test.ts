import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db.js';
import {
  assessmentItemClos,
  assessmentItems,
  assessments,
  attainmentPolicies,
  courseOfferings,
  enrollments,
  notifications,
  rubricCriteria,
  semesters,
  submissionCriterionGrades,
  submissionItemGrades,
  submissions,
} from '../src/db/schema.js';
import { createAssessmentWithItems, createScenario, resetDb } from './helpers.js';

describe('database integrity constraints', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('refuses to assign an offering to a non-tutor account', async () => {
    const scenario = await createScenario();
    await expect(
      db.insert(courseOfferings).values({
          courseId: scenario.course.id,
          semesterId: scenario.semester.id,
          tutorId: scenario.admin.id,
          sectionName: 'INVALID',
      })
    ).rejects.toThrow();
  });

  it('refuses a grade above the item maximum', async () => {
    const scenario = await createScenario();
    const assessment = await createAssessmentWithItems(scenario.offering.id, scenario.tutor.id, scenario.clo.id, { publish: true });
    const [submission] = await db.insert(submissions).values({
      assessmentId: assessment.id, studentId: scenario.students[0].studentProfile!.id, content: 'x',
    }).returning();
    await expect(
      db.insert(submissionItemGrades).values({
          submissionId: submission.id,
          itemId: assessment.items[0].id,
          marks: Number(assessment.items[0].maxMarks) + 1,
          state: 'GRADED',
          gradedById: scenario.tutor.id,
      })
    ).rejects.toThrow();
  });

  it('refuses negative marks', async () => {
    const scenario = await createScenario();
    const assessment = await createAssessmentWithItems(scenario.offering.id, scenario.tutor.id, scenario.clo.id, { publish: true });
    const [submission] = await db.insert(submissions).values({
      assessmentId: assessment.id, studentId: scenario.students[0].studentProfile!.id, content: 'x',
    }).returning();
    await expect(
      db.insert(submissionItemGrades).values({
          submissionId: submission.id,
          itemId: assessment.items[0].id,
          marks: -1,
          state: 'GRADED',
          gradedById: scenario.tutor.id,
      })
    ).rejects.toThrow();
  });

  it('refuses evidence mapping an item to another course CLO', async () => {
    const scenario = await createScenario();
    const assessment = await createAssessmentWithItems(scenario.offering.id, scenario.tutor.id, scenario.clo.id);
    await expect(
      db.insert(assessmentItemClos).values({ itemId: assessment.items[0].id, cloId: scenario.otherClo.id, weight: 1 })
    ).rejects.toThrow();
  });

  it('refuses a rubric criterion mark above its maximum', async () => {
    const scenario = await createScenario();
    const [assessment] = await db.insert(assessments).values({
        offeringId: scenario.offering.id,
        title: 'Rubric constraint',
        type: 'PROJECT',
        maxMarks: 20,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        createdById: scenario.tutor.id,
      }).returning();
    const [item] = await db.insert(assessmentItems).values({
      assessmentId: assessment.id, label: 'Report', maxMarks: 20, position: 0,
    }).returning();
    await db.insert(assessmentItemClos).values({ itemId: item.id, cloId: scenario.clo.id, weight: 1 });
    const [criterion] = await db.insert(rubricCriteria).values({
      itemId: item.id, label: 'Evidence', maxMarks: 8, position: 0,
    }).returning();
    const [submission] = await db.insert(submissions).values({
      assessmentId: assessment.id, studentId: scenario.students[0].studentProfile!.id, content: 'x',
    }).returning();
    await expect(
      db.insert(submissionCriterionGrades).values({ submissionId: submission.id, criterionId: criterion.id, marks: 9 })
    ).rejects.toThrow();
  });

  it('refuses a submission from a student not enrolled in the offering', async () => {
    const scenario = await createScenario();
    const assessment = await createAssessmentWithItems(scenario.offering.id, scenario.tutor.id, scenario.clo.id, { publish: true });
    await expect(
      db.insert(submissions).values({ assessmentId: assessment.id, studentId: scenario.outsideStudent.studentProfile!.id, content: 'x' })
    ).rejects.toThrow();
  });

  it('prevents duplicate enrolments', async () => {
    const scenario = await createScenario();
    await expect(
      db.insert(enrollments).values({ studentId: scenario.students[0].studentProfile!.id, offeringId: scenario.offering.id })
    ).rejects.toThrow();
  });

  it('allows only one active academic session', async () => {
    await createScenario();
    await expect(
      db.insert(semesters).values({ name: 'Fall 2026', startDate: new Date('2026-08-01'), endDate: new Date('2026-12-31'), isActive: true })
    ).rejects.toThrow();
  });

  it('allows only one active attainment policy', async () => {
    const scenario = await createScenario();
    await expect(
      db.insert(attainmentPolicies).values({
          name: 'Second active policy',
          version: 'other',
          config: scenario.policy.config as never,
          isActive: true,
          createdById: scenario.admin.id,
      })
    ).rejects.toThrow();
  });

  it('requires a delivered timestamp for a delivered notification', async () => {
    const scenario = await createScenario();
    await expect(
      db.insert(notifications).values({
          userId: scenario.students[0].id,
          type: 'SYSTEM',
          title: 'Invalid delivery',
          body: 'Missing timestamp',
          deliveryStatus: 'DELIVERED',
      })
    ).rejects.toThrow();
  });
});
