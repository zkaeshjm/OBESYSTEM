import { count, eq, sql } from 'drizzle-orm';
import { db as database, disconnectDb, type DbTransaction } from './lib/db.js';
import { hashPassword } from './lib/password.js';
import { env } from './config/env.js';
import { DEFAULT_POLICY, ENGINE_VERSION } from './services/attainment/policy.js';
import { computeOfferingAttainment } from './services/attainment-service.js';
import {
  assessmentItemClos,
  assessmentItems,
  assessments,
  attainmentPolicies,
  attainmentRuns,
  auditLogs,
  cloAttainment,
  cloMeasurementCriteria,
  cloPloMappings,
  clos,
  courseMaterials,
  courseOfferings,
  courses,
  departments,
  enrollments,
  gradeChanges,
  improvementActionPlans,
  notifications,
  plos,
  ploAttainment,
  programs,
  refreshTokens,
  rubricCriteria,
  semesters,
  studentProfiles,
  submissionCriterionGrades,
  submissionItemGrades,
  submissions,
  users,
} from './db/schema.js';

const day = (offset: number) => {
  const date = new Date();
  date.setUTCHours(12, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offset);
  return date;
};

type AssessmentItemSeed = Pick<typeof assessmentItems.$inferInsert, 'label' | 'prompt' | 'maxMarks' | 'position'> & {
  clos: Array<{ cloId: string; weight: number }>;
};

async function createAssessment(
  tx: DbTransaction,
  values: typeof assessments.$inferInsert,
  itemSeeds: AssessmentItemSeed[],
) {
  const [assessment] = await tx.insert(assessments).values(values).returning();
  const items = [];
  for (const itemSeed of itemSeeds) {
    const [item] = await tx.insert(assessmentItems).values({
      assessmentId: assessment.id,
      label: itemSeed.label,
      prompt: itemSeed.prompt,
      maxMarks: itemSeed.maxMarks,
      position: itemSeed.position,
    }).returning();
    items.push(item);
    if (itemSeed.clos.length) {
      await tx.insert(assessmentItemClos).values(itemSeed.clos.map((mapping) => ({
        itemId: item.id,
        ...mapping,
      })));
    }
  }
  return { assessment, items };
}

async function seed(tx: DbTransaction) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('obe-demo-seed'))`);
  const force = process.env.FORCE_SEED === 'true';
  const [{ value: existing }] = await tx.select({ value: count() }).from(users);
  if (existing > 0 && !force) {
    console.log('[seed] Database already contains users. Skipping demo seed.');
    return;
  }

  if (force && existing > 0) {
    console.log('[seed] FORCE_SEED=true — clearing existing data.');
    for (const table of [
      auditLogs, notifications, improvementActionPlans, ploAttainment, cloAttainment,
      attainmentRuns, attainmentPolicies, gradeChanges, submissionCriterionGrades,
      submissionItemGrades, submissions, rubricCriteria, assessmentItemClos,
      assessmentItems, assessments, courseMaterials, enrollments, courseOfferings,
      cloPloMappings, cloMeasurementCriteria, clos, plos, courses, studentProfiles,
      refreshTokens, users, semesters, programs, departments,
    ]) await tx.delete(table);
  }

  const [adminHash, tutorHash, studentHash] = await Promise.all([
    hashPassword(env.SEED_ADMIN_PASSWORD),
    hashPassword(env.SEED_TUTOR_PASSWORD),
    hashPassword(env.SEED_STUDENT_PASSWORD),
  ]);

  const [department] = await tx.insert(departments).values({
      name: 'University Institute of Information Technology',
      code: 'UIIT',
      hodName: 'Dr. Yasir Hafeez',
      contact: '051-9281234',
    }).returning();

  const [bscs, bsse] = await Promise.all([
    tx.insert(programs).values({ departmentId: department.id, name: 'BS Computer Science', code: 'BSCS', creditHours: 136, accreditationBody: 'PEC' }).returning().then(([row]) => row),
    tx.insert(programs).values({ departmentId: department.id, name: 'BS Software Engineering', code: 'BSSE', creditHours: 140, accreditationBody: 'PEC' }).returning().then(([row]) => row),
  ]);

  const [spring2026, fall2025] = await Promise.all([
    tx.insert(semesters).values({ name: 'Spring 2026', startDate: new Date('2026-02-01'), endDate: new Date('2026-06-15'), isActive: true }).returning().then(([row]) => row),
    tx.insert(semesters).values({ name: 'Fall 2025', startDate: new Date('2025-09-01'), endDate: new Date('2026-01-15'), isActive: false }).returning().then(([row]) => row),
  ]);

  const [ds, ml, databaseCourse, se] = await Promise.all([
    tx.insert(courses).values({ programId: bscs.id, code: 'CS-301', title: 'Data Structures', creditHours: 3, description: 'Core data structures and algorithm analysis.' }).returning().then(([row]) => row),
    tx.insert(courses).values({ programId: bscs.id, code: 'CS-401', title: 'Machine Learning', creditHours: 3, description: 'Supervised and unsupervised learning with applied projects.' }).returning().then(([row]) => row),
    tx.insert(courses).values({ programId: bscs.id, code: 'CS-302', title: 'Database Systems', creditHours: 3, description: 'Relational modelling, SQL and transaction processing.' }).returning().then(([row]) => row),
    tx.insert(courses).values({ programId: bsse.id, code: 'SE-301', title: 'Software Architecture', creditHours: 3, description: 'Architectural styles, quality attributes and documentation.' }).returning().then(([row]) => row),
  ]);

  const [admin, sara, hamza, ayesha] = await Promise.all([
    tx.insert(users).values({
        name: 'Dr. Ahmad Khan',
        email: env.SEED_ADMIN_EMAIL,
        passwordHash: adminHash,
        role: 'ADMIN',
        departmentId: department.id,
        employeeNo: 'UIIT-ADM-001',
      }).returning().then(([row]) => row),
    tx.insert(users).values({
        name: 'Dr. Sara Malik',
        email: 'sara.malik@uiit.edu.pk',
        passwordHash: tutorHash,
        role: 'TUTOR',
        departmentId: department.id,
        employeeNo: 'UIIT-TUT-002',
      }).returning().then(([row]) => row),
    tx.insert(users).values({
        name: 'Prof. Hamza Tariq',
        email: 'hamza.tariq@uiit.edu.pk',
        passwordHash: tutorHash,
        role: 'TUTOR',
        departmentId: department.id,
        employeeNo: 'UIIT-TUT-003',
      }).returning().then(([row]) => row),
    tx.insert(users).values({
        name: 'Dr. Ayesha Noor',
        email: 'ayesha.noor@uiit.edu.pk',
        passwordHash: tutorHash,
        role: 'TUTOR',
        departmentId: department.id,
        employeeNo: 'UIIT-TUT-004',
      }).returning().then(([row]) => row),
  ]);

  const studentNames = [
    ['Bilal Ahmed', 'BSCS-2022-001'],
    ['Ayesha Khan', 'BSCS-2022-002'],
    ['Hamna Raza', 'BSCS-2022-003'],
    ['Usman Ali', 'BSCS-2022-004'],
    ['Zainab Fatima', 'BSCS-2022-005'],
    ['Omar Farooq', 'BSCS-2022-006'],
    ['Hira Malik', 'BSCS-2022-007'],
    ['Ali Hassan', 'BSCS-2023-001'],
    ['Mahnoor Akram', 'BSCS-2023-002'],
    ['Taimoor Shah', 'BSCS-2023-003'],
    ['Noor ul Ain', 'BSSE-2023-001'],
    ['Sami Ullah', 'BSSE-2023-002'],
    ['Iqra Aslam', 'BSSE-2023-003'],
    ['Daniyal Riaz', 'BSSE-2023-004'],
  ];

  const students = [];
  for (const [index, [name, rollNo]] of studentNames.entries()) {
    const email = `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@student.uiit.edu.pk`;
    const [user] = await tx.insert(users).values({
        name,
        email,
        passwordHash: studentHash,
        role: 'STUDENT',
        departmentId: department.id,
      }).returning({ id: users.id });
    const [profile] = await tx.insert(studentProfiles).values({
      userId: user.id,
      rollNo,
      programId: index < 10 ? bscs.id : bsse.id,
      batch: rollNo.includes('2022') ? '2022' : '2023',
    }).returning();
    students.push(profile);
  }

  /* ------------------------------ Outcomes ------------------------------ */
  const bscsPlos = await Promise.all(
    [
      ['PLO-1', 'Knowledge', 'COGNITIVE', 'PEC Criterion 4(a)', 65],
      ['PLO-2', 'Problem Analysis', 'COGNITIVE', 'PEC Criterion 4(b)', 65],
      ['PLO-3', 'Design and Development of Solutions', 'COGNITIVE', 'PEC Criterion 4(c)', 65],
      ['PLO-4', 'Investigation', 'COGNITIVE', 'PEC Criterion 4(d)', 60],
      ['PLO-5', 'Modern Tool Usage', 'PSYCHOMOTOR', 'PEC Criterion 4(e)', 60],
    ].map(([code, description, bloomDomain, accreditationRef, target]) =>
      tx.insert(plos).values({
          programId: bscs.id,
          code: code as string,
          description: description as string,
          bloomDomain: bloomDomain as 'COGNITIVE',
          accreditationRef: accreditationRef as string,
          targetAttainment: target as number,
        }).returning().then(([row]) => row)
    )
  );
  const bssePlos = await Promise.all(
    [
      ['PLO-1', 'Engineering Knowledge', 'COGNITIVE', 65],
      ['PLO-2', 'Problem Analysis', 'COGNITIVE', 65],
      ['PLO-3', 'Design/Development of Solutions', 'COGNITIVE', 65],
    ].map(([code, description, bloomDomain, target]) =>
      tx.insert(plos).values({
          programId: bsse.id,
          code: code as string,
          description: description as string,
          bloomDomain: bloomDomain as 'COGNITIVE',
          targetAttainment: target as number,
        }).returning().then(([row]) => row)
    )
  );
  const ploByCode = new Map(bscsPlos.map((plo) => [plo.code, plo]));

  const mlClos: Array<{ id: string }> = [];
  for (const [code, description, bloomLevel, mappings] of [
    ['CLO-1', 'Analyze supervised learning algorithms for classification and regression tasks', 'ANALYZE', [['PLO-2', 3]]],
    ['CLO-2', 'Evaluate model performance using appropriate metrics and validation strategies', 'EVALUATE', [['PLO-2', 2], ['PLO-3', 2]]],
    ['CLO-3', 'Design end-to-end machine learning pipelines for real-world problems', 'CREATE', [['PLO-3', 3], ['PLO-5', 1]]],
  ] as Array<[string, string, 'ANALYZE', Array<[string, number]>]>) {
    const [clo] = await tx.insert(clos).values({
        courseId: ml.id,
        code,
        description,
        bloomLevel: bloomLevel as 'ANALYZE' | 'EVALUATE' | 'CREATE',
        masteryThreshold: 60,
        approvalStatus: 'APPROVED',
        createdById: sara.id,
        approvedById: admin.id,
        approvedAt: new Date(),
      }).returning();
    await tx.insert(cloPloMappings).values(mappings.map(([ploCode, weight]) => ({
      cloId: clo.id, ploId: ploByCode.get(ploCode)!.id, weight,
    })));
    mlClos.push(clo);
  }
  const [pendingClo] = await tx.insert(clos).values({
      courseId: ml.id,
      code: 'CLO-4',
      description: 'Communicate machine learning findings to technical and non-technical audiences',
      bloomLevel: 'APPLY',
      masteryThreshold: 50,
      approvalStatus: 'PENDING',
      createdById: sara.id,
    }).returning();
  await tx.insert(cloPloMappings).values({ cloId: pendingClo.id, ploId: ploByCode.get('PLO-4')!.id, weight: 2 });

  const dsClos: Array<{ id: string }> = [];
  for (const [code, description, bloomLevel, mappings] of [
    ['CLO-1', 'Explain the operations and complexity of core data structures', 'UNDERSTAND', [['PLO-1', 3]]],
    ['CLO-2', 'Analyze time and space complexity of algorithms', 'ANALYZE', [['PLO-2', 3]]],
    ['CLO-3', 'Apply appropriate data structures to solve programming problems', 'APPLY', [['PLO-3', 2]]],
  ] as Array<[string, string, 'UNDERSTAND', Array<[string, number]>]>) {
    const [clo] = await tx.insert(clos).values({
        courseId: ds.id,
        code,
        description,
        bloomLevel: bloomLevel as 'UNDERSTAND' | 'ANALYZE' | 'APPLY',
        masteryThreshold: 55,
        approvalStatus: 'APPROVED',
        createdById: hamza.id,
        approvedById: admin.id,
        approvedAt: new Date(),
      }).returning();
    await tx.insert(cloPloMappings).values(mappings.map(([ploCode, weight]) => ({
      cloId: clo.id, ploId: ploByCode.get(ploCode)!.id, weight,
    })));
    dsClos.push(clo);
  }

  const seClos: Array<{ id: string }> = [];
  for (const [code, description, bloomLevel, weight] of [
    ['CLO-1', 'Design software architectures that satisfy quality attributes', 'CREATE', 3],
    ['CLO-2', 'Evaluate architectural trade-offs using documented scenarios', 'EVALUATE', 2],
  ] as Array<[string, string, 'CREATE', number]>) {
    const [clo] = await tx.insert(clos).values({
        courseId: se.id,
        code,
        description,
        bloomLevel: bloomLevel as 'CREATE' | 'EVALUATE',
        masteryThreshold: 55,
        approvalStatus: 'APPROVED',
        createdById: ayesha.id,
        approvedById: admin.id,
        approvedAt: new Date(),
      }).returning();
    await tx.insert(cloPloMappings).values({ cloId: clo.id, ploId: bssePlos[2].id, weight });
    seClos.push(clo);
  }

  /* ----------------------------- Offerings ------------------------------ */
  const [mlOffering] = await tx.insert(courseOfferings).values({
      courseId: ml.id,
      semesterId: spring2026.id,
      tutorId: sara.id,
      sectionName: 'BSCS-4A',
      status: 'ACTIVE',
      reportingPeriod: 'Spring 2026',
    }).returning();
  const [dsOffering] = await tx.insert(courseOfferings).values({
      courseId: ds.id,
      semesterId: spring2026.id,
      tutorId: hamza.id,
      sectionName: 'BSCS-2A',
      status: 'ACTIVE',
      reportingPeriod: 'Spring 2026',
    }).returning();
  const [seOffering] = await tx.insert(courseOfferings).values({
      courseId: se.id,
      semesterId: spring2026.id,
      tutorId: ayesha.id,
      sectionName: 'BSSE-3A',
      status: 'ACTIVE',
      reportingPeriod: 'Spring 2026',
    }).returning();
  await tx.insert(courseOfferings).values({
      courseId: databaseCourse.id,
      semesterId: spring2026.id,
      tutorId: hamza.id,
      sectionName: 'BSCS-3A',
      status: 'PLANNED',
      reportingPeriod: 'Spring 2026',
  });
  await tx.insert(courseOfferings).values({
      courseId: ml.id,
      semesterId: fall2025.id,
      tutorId: sara.id,
      sectionName: 'BSCS-4A',
      status: 'COMPLETED',
      reportingPeriod: 'Fall 2025',
  });

  // ML cohort: first 8 BSCS students. DS: first 6. SE: 4 BSSE students.
  await tx.insert(enrollments).values([
      ...students.slice(0, 8).map((student) => ({ studentId: student.id, offeringId: mlOffering.id })),
      ...students.slice(0, 6).map((student) => ({ studentId: student.id, offeringId: dsOffering.id })),
      ...students.slice(10, 14).map((student) => ({ studentId: student.id, offeringId: seOffering.id })),
    ]);

  /* ---------------------------- Assessments ----------------------------- */
  const { assessment: mlProject, items: mlProjectItems } = await createAssessment(tx, {
      offeringId: mlOffering.id,
      title: 'Applied Machine Learning Project',
      type: 'ASSIGNMENT',
      instructions:
        'Submit a single report covering exploratory analysis, model evaluation and a reproducible pipeline. Include your code repository link in the appendix.',
      maxMarks: 100,
      dueAt: day(-10),
      publishedAt: day(-25),
      resultsPublishedAt: day(-3),
      status: 'PUBLISHED',
      createdById: sara.id,
    }, [
      { label: 'EDA and preprocessing', prompt: 'Explore the dataset and justify preprocessing decisions.', maxMarks: 20, position: 0, clos: [{ cloId: mlClos[0].id, weight: 1 }] },
      { label: 'Model evaluation', prompt: 'Compare at least two models with appropriate validation and metrics.', maxMarks: 30, position: 1, clos: [{ cloId: mlClos[1].id, weight: 2 }] },
      { label: 'Pipeline design', prompt: 'Document a reproducible end-to-end pipeline.', maxMarks: 50, position: 2, clos: [{ cloId: mlClos[2].id, weight: 1 }] },
    ]);

  const { assessment: mlQuiz } = await createAssessment(tx, {
      offeringId: mlOffering.id,
      title: 'Quiz 1 — Regression Foundations',
      type: 'QUIZ',
      instructions: 'Answer all short questions. One attempt only.',
      maxMarks: 20,
      dueAt: day(3),
      publishedAt: day(-2),
      status: 'PUBLISHED',
      createdById: sara.id,
    }, [
      { label: 'Short answers', prompt: 'Explain bias-variance trade-off and regularisation.', maxMarks: 20, position: 0, clos: [{ cloId: mlClos[0].id, weight: 1 }] },
    ]);

  await createAssessment(tx, {
      offeringId: mlOffering.id,
      title: 'Assignment 2 — Feature Engineering',
      type: 'ASSIGNMENT',
      maxMarks: 20,
      dueAt: day(14),
      status: 'DRAFT',
      createdById: sara.id,
    }, [
      { label: 'Feature study', maxMarks: 20, position: 0, clos: [{ cloId: mlClos[1].id, weight: 1 }] },
    ]);

  const { assessment: dsAssignment, items: dsAssignmentItems } = await createAssessment(tx, {
      offeringId: dsOffering.id,
      title: 'Data Structures Assignment 1',
      type: 'ASSIGNMENT',
      maxMarks: 40,
      dueAt: day(-5),
      publishedAt: day(-20),
      resultsPublishedAt: day(-1),
      status: 'PUBLISHED',
      createdById: hamza.id,
    }, [
      { label: 'Complexity analysis', maxMarks: 20, position: 0, clos: [{ cloId: dsClos[1].id, weight: 1 }] },
      { label: 'Implementation', maxMarks: 20, position: 1, clos: [{ cloId: dsClos[2].id, weight: 1 }] },
    ]);

  // Deliberate spread: CLO-1 high, CLO-2 mixed, CLO-3 below target.
  const mlMarks = [
    [19, 28, 40],
    [18, 26, 35],
    [17, 24, 30],
    [16, 22, 25],
    [15, 18, 20],
    [14, 15, 15],
    [12, 12, 10],
    [10, 8, 5],
  ];
  for (const [index, student] of students.slice(0, 8).entries()) {
    const marks = mlMarks[index];
    const [submission] = await tx.insert(submissions).values({
        assessmentId: mlProject.id,
        studentId: student.id,
        content: `Project report submitted by ${student.rollNo}.`,
        status: 'GRADED',
        submittedAt: day(-12),
        gradedAt: day(-4),
        overallFeedback: 'Good structure. Strengthen evaluation depth and reproducibility notes.',
      }).returning();
    await tx.insert(submissionItemGrades).values(mlProjectItems.map((item, itemIndex) => ({
        submissionId: submission.id,
        itemId: item.id,
        marks: marks[itemIndex],
        state: 'GRADED' as const,
        feedback: itemIndex === 2 ? 'Pipeline steps are present but reproducibility is partial.' : 'Meets expectations.',
        gradedById: sara.id,
        gradedAt: day(-4),
      })));
  }

  const dsMarks = [
    [18, 18],
    [16, 15],
    [14, 13],
    [12, 11],
    [10, 9],
    [8, 7],
  ];
  for (const [index, student] of students.slice(0, 6).entries()) {
    const [submission] = await tx.insert(submissions).values({
        assessmentId: dsAssignment.id,
        studentId: student.id,
        content: `Assignment submitted by ${student.rollNo}.`,
        status: 'GRADED',
        submittedAt: day(-7),
        gradedAt: day(-2),
        overallFeedback: 'Clear complexity analysis.',
      }).returning();
    await tx.insert(submissionItemGrades).values(dsAssignmentItems.map((item, itemIndex) => ({
        submissionId: submission.id,
        itemId: item.id,
        marks: dsMarks[index][itemIndex],
        state: 'GRADED' as const,
        gradedById: hamza.id,
        gradedAt: day(-2),
      })));
  }

  /* ------------------------ Policy and attainment ----------------------- */
  const [policy] = await tx.insert(attainmentPolicies).values({
      name: 'Institutional OBE Policy (default)',
      version: '2026.1',
      description:
        'Student-mastery CLO attainment with a cohort target, excluded missing evidence, and cohort-weighted CLO-to-PLO roll-up. Configurable; not a universal OBE formula.',
      config: DEFAULT_POLICY as never,
      isActive: true,
      createdById: admin.id,
    }).returning();

  const mlRunResult = await computeOfferingAttainment(mlOffering.id, {
    policy: DEFAULT_POLICY,
    persist: true,
    computedById: sara.id,
    policyId: policy.id,
    reportingPeriod: 'Spring 2026',
  }, tx);
  if (mlRunResult.run) {
    await tx.update(attainmentRuns).set({ isFrozen: true, frozenAt: new Date() }).where(eq(attainmentRuns.id, mlRunResult.run.id));
  }
  const dsRunResult = await computeOfferingAttainment(dsOffering.id, {
    policy: DEFAULT_POLICY,
    persist: true,
    computedById: hamza.id,
    policyId: policy.id,
    reportingPeriod: 'Spring 2026',
  }, tx);
  if (dsRunResult.run) {
    await tx.update(attainmentRuns).set({ isFrozen: true, frozenAt: new Date() }).where(eq(attainmentRuns.id, dsRunResult.run.id));
  }

  const mlClo3 = mlRunResult.output?.cloResults.find((result) => result.cloId === mlClos[2].id);
  await tx.insert(improvementActionPlans).values({
      offeringId: mlOffering.id,
      cloId: mlClos[2].id,
      createdById: sara.id,
      title: 'Strengthen reproducible pipeline evidence',
      description:
        'Add a scaffolded pipeline workshop and require a reproducible notebook with pinned dependencies. Evaluate against the next cohort.',
      status: 'IN_PROGRESS',
      dueDate: day(45),
  });

  /* --------------------------- Notifications ---------------------------- */
  const studentsInMl = students.slice(0, 8);
  await tx.insert(notifications).values([
      ...studentsInMl.map((student) => ({
        userId: student.userId,
        type: 'ASSESSMENT_PUBLISHED' as const,
        title: 'New assessment published',
        body: 'Quiz 1 — Regression Foundations is now available, due in three days.',
        link: `/assessments/${mlQuiz.id}`,
        deliveryStatus: 'DELIVERED' as const,
        deliveredAt: new Date(),
      })),
      ...studentsInMl.map((student) => ({
        userId: student.userId,
        type: 'GRADE_PUBLISHED' as const,
        title: 'Results published',
        body: 'Your results and feedback for Applied Machine Learning Project are available.',
        link: `/assessments/${mlProject.id}`,
        deliveryStatus: 'DELIVERED' as const,
        deliveredAt: new Date(),
      })),
      {
        userId: admin.id,
        type: 'SYSTEM' as const,
        title: 'CLO awaiting approval',
        body: 'CLO-4 for CS-401 Machine Learning was submitted by Dr. Sara Malik.',
        link: '/courses',
        deliveryStatus: 'DELIVERED' as const,
        deliveredAt: new Date(),
      },
      {
        userId: sara.id,
        type: 'IMPROVEMENT_PLAN' as const,
        title: 'Attainment gap identified',
        body: 'CLO-3 in CS-401 is below its cohort target. An improvement plan is in progress.',
        link: '/reports',
        deliveryStatus: 'DELIVERED' as const,
        deliveredAt: new Date(),
      },
    ]);

  await tx.insert(auditLogs).values([
      {
        actorId: admin.id,
        actorEmail: admin.email,
        action: 'INSERT',
        entityType: 'Program',
        entityId: bscs.id,
        metadata: { code: 'BSCS' },
        ip: '127.0.0.1',
      },
      {
        actorId: sara.id,
        actorEmail: sara.email,
        action: 'PUBLISH',
        entityType: 'Assessment',
        entityId: mlProject.id,
        metadata: { offeringId: mlOffering.id },
        ip: '127.0.0.1',
      },
      {
        actorId: sara.id,
        actorEmail: sara.email,
        action: 'COMPUTE_ATTAINMENT',
        entityType: 'AttainmentRun',
        entityId: mlRunResult.run?.id ?? null,
        metadata: { policyVersion: policy.version, engineVersion: ENGINE_VERSION },
        ip: '127.0.0.1',
      },
      {
        actorId: admin.id,
        actorEmail: admin.email,
        action: 'FINALIZE',
        entityType: 'AttainmentRun',
        entityId: mlRunResult.run?.id ?? null,
        metadata: { frozen: true },
        ip: '127.0.0.1',
      },
    ]);

  return { mlClo3 };
}

async function main() {
  const seeded = await database.transaction(seed);
  if (!seeded) return;

  const { mlClo3 } = seeded;
  console.log('[seed] Complete.');
  console.log(`[seed] Admin: ${env.SEED_ADMIN_EMAIL}`);
  console.log('[seed] Tutor: sara.malik@uiit.edu.pk / hamza.tariq@uiit.edu.pk');
  console.log('[seed] Student: bilal.ahmed@student.uiit.edu.pk');
  console.log(`[seed] CLO-3 attainment (CS-401): ${mlClo3?.attainmentPct ?? 'n/a'}% (${mlClo3?.status ?? 'n/a'})`);
}

main()
  .catch((error) => {
    console.error('[seed] failed', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDb();
  });
