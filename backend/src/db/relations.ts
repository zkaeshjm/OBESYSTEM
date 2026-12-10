import { relations } from "drizzle-orm/relations";
import { users, refreshTokens, departments, programs, courses, studentProfiles, enrollments, courseOfferings, assessments, submissions, attainmentPolicies, attainmentRuns, cloAttainment, clos, ploAttainment, plos, auditLogs, cloPloMappings, assessmentItems, assessmentItemClos, submissionItemGrades, semesters, notifications, courseMaterials, improvementActionPlans, rubricCriteria, submissionCriterionGrades, gradeChanges, registrationRequests, cloMeasurementCriteria } from "./schema.js";

export const refreshTokensRelations = relations(refreshTokens, ({one}) => ({
	user: one(users, {
		fields: [refreshTokens.userId],
		references: [users.id]
	}),
}));

export const usersRelations = relations(users, ({one, many}) => ({
	refreshTokens: many(refreshTokens),
	studentProfile: one(studentProfiles),
	attainmentPolicies: many(attainmentPolicies),
	attainmentRuns: many(attainmentRuns),
	auditLogs: many(auditLogs),
	createdClos: many(clos, {
		relationName: "clos_createdById_users_id"
	}),
	approvedClos: many(clos, {
		relationName: "clos_approvedById_users_id"
	}),
	department: one(departments, {
		fields: [users.departmentId],
		references: [departments.id]
	}),
	gradedItems: many(submissionItemGrades),
	tutorOfferings: many(courseOfferings),
	notifications: many(notifications),
	createdAssessments: many(assessments),
	materials: many(courseMaterials),
	actionPlans: many(improvementActionPlans),
	gradeChanges: many(gradeChanges),
	reviewedRegistrations: many(registrationRequests, {
		relationName: "registrationRequests_reviewedById_users_id"
	}),
	approvedRegistrations: many(registrationRequests, {
		relationName: "registrationRequests_createdUserId_users_id"
	}),
}));

export const programsRelations = relations(programs, ({one, many}) => ({
	department: one(departments, {
		fields: [programs.departmentId],
		references: [departments.id]
	}),
	courses: many(courses),
	studentProfiles: many(studentProfiles),
	plos: many(plos),
	registrationRequests: many(registrationRequests),
}));

export const departmentsRelations = relations(departments, ({many}) => ({
	programs: many(programs),
	users: many(users),
	registrationRequests: many(registrationRequests),
}));

export const coursesRelations = relations(courses, ({one, many}) => ({
	program: one(programs, {
		fields: [courses.programId],
		references: [programs.id]
	}),
	clos: many(clos),
	courseOfferings: many(courseOfferings),
}));

export const studentProfilesRelations = relations(studentProfiles, ({one, many}) => ({
	user: one(users, {
		fields: [studentProfiles.userId],
		references: [users.id]
	}),
	program: one(programs, {
		fields: [studentProfiles.programId],
		references: [programs.id]
	}),
	enrollments: many(enrollments),
	submissions: many(submissions),
}));

export const enrollmentsRelations = relations(enrollments, ({one}) => ({
	student: one(studentProfiles, {
		fields: [enrollments.studentId],
		references: [studentProfiles.id]
	}),
	offering: one(courseOfferings, {
		fields: [enrollments.offeringId],
		references: [courseOfferings.id]
	}),
}));

export const courseOfferingsRelations = relations(courseOfferings, ({one, many}) => ({
	enrollments: many(enrollments),
	attainmentRuns: many(attainmentRuns),
	course: one(courses, {
		fields: [courseOfferings.courseId],
		references: [courses.id]
	}),
	semester: one(semesters, {
		fields: [courseOfferings.semesterId],
		references: [semesters.id]
	}),
	tutor: one(users, {
		fields: [courseOfferings.tutorId],
		references: [users.id]
	}),
	assessments: many(assessments),
	courseMaterials: many(courseMaterials),
	improvementActionPlans: many(improvementActionPlans),
}));

export const submissionsRelations = relations(submissions, ({one, many}) => ({
	assessment: one(assessments, {
		fields: [submissions.assessmentId],
		references: [assessments.id]
	}),
	student: one(studentProfiles, {
		fields: [submissions.studentId],
		references: [studentProfiles.id]
	}),
	grades: many(submissionItemGrades),
	criterionGrades: many(submissionCriterionGrades),
	gradeChanges: many(gradeChanges),
}));

export const assessmentsRelations = relations(assessments, ({one, many}) => ({
	submissions: many(submissions),
	assessmentItems: many(assessmentItems),
	offering: one(courseOfferings, {
		fields: [assessments.offeringId],
		references: [courseOfferings.id]
	}),
	createdBy: one(users, {
		fields: [assessments.createdById],
		references: [users.id]
	}),
}));

export const attainmentPoliciesRelations = relations(attainmentPolicies, ({one, many}) => ({
	user: one(users, {
		fields: [attainmentPolicies.createdById],
		references: [users.id]
	}),
	attainmentRuns: many(attainmentRuns),
}));

export const attainmentRunsRelations = relations(attainmentRuns, ({one, many}) => ({
	offering: one(courseOfferings, {
		fields: [attainmentRuns.offeringId],
		references: [courseOfferings.id]
	}),
	policy: one(attainmentPolicies, {
		fields: [attainmentRuns.policyId],
		references: [attainmentPolicies.id]
	}),
	computedBy: one(users, {
		fields: [attainmentRuns.computedById],
		references: [users.id]
	}),
	cloResults: many(cloAttainment),
	ploResults: many(ploAttainment),
}));

export const cloAttainmentRelations = relations(cloAttainment, ({one}) => ({
	attainmentRun: one(attainmentRuns, {
		fields: [cloAttainment.runId],
		references: [attainmentRuns.id]
	}),
	clo: one(clos, {
		fields: [cloAttainment.cloId],
		references: [clos.id]
	}),
}));

export const closRelations = relations(clos, ({one, many}) => ({
	cloAttainments: many(cloAttainment),
	course: one(courses, {
		fields: [clos.courseId],
		references: [courses.id]
	}),
	user_createdById: one(users, {
		fields: [clos.createdById],
		references: [users.id],
		relationName: "clos_createdById_users_id"
	}),
	user_approvedById: one(users, {
		fields: [clos.approvedById],
		references: [users.id],
		relationName: "clos_approvedById_users_id"
	}),
	cloPloMappings: many(cloPloMappings),
	assessmentItemClos: many(assessmentItemClos),
	improvementActionPlans: many(improvementActionPlans),
	cloMeasurementCriteria: many(cloMeasurementCriteria),
}));

export const ploAttainmentRelations = relations(ploAttainment, ({one}) => ({
	attainmentRun: one(attainmentRuns, {
		fields: [ploAttainment.runId],
		references: [attainmentRuns.id]
	}),
	plo: one(plos, {
		fields: [ploAttainment.ploId],
		references: [plos.id]
	}),
}));

export const plosRelations = relations(plos, ({one, many}) => ({
	ploAttainments: many(ploAttainment),
	program: one(programs, {
		fields: [plos.programId],
		references: [programs.id]
	}),
	cloPloMappings: many(cloPloMappings),
}));

export const auditLogsRelations = relations(auditLogs, ({one}) => ({
	user: one(users, {
		fields: [auditLogs.actorId],
		references: [users.id]
	}),
}));

export const cloPloMappingsRelations = relations(cloPloMappings, ({one}) => ({
	clo: one(clos, {
		fields: [cloPloMappings.cloId],
		references: [clos.id]
	}),
	plo: one(plos, {
		fields: [cloPloMappings.ploId],
		references: [plos.id]
	}),
}));

export const assessmentItemClosRelations = relations(assessmentItemClos, ({one}) => ({
	item: one(assessmentItems, {
		fields: [assessmentItemClos.itemId],
		references: [assessmentItems.id]
	}),
	clo: one(clos, {
		fields: [assessmentItemClos.cloId],
		references: [clos.id]
	}),
}));

export const assessmentItemsRelations = relations(assessmentItems, ({one, many}) => ({
	cloMappings: many(assessmentItemClos),
	assessment: one(assessments, {
		fields: [assessmentItems.assessmentId],
		references: [assessments.id]
	}),
	grades: many(submissionItemGrades),
	rubricCriteria: many(rubricCriteria),
	gradeChanges: many(gradeChanges),
}));

export const submissionItemGradesRelations = relations(submissionItemGrades, ({one}) => ({
	submission: one(submissions, {
		fields: [submissionItemGrades.submissionId],
		references: [submissions.id]
	}),
	item: one(assessmentItems, {
		fields: [submissionItemGrades.itemId],
		references: [assessmentItems.id]
	}),
	gradedBy: one(users, {
		fields: [submissionItemGrades.gradedById],
		references: [users.id]
	}),
}));

export const semestersRelations = relations(semesters, ({many}) => ({
	offerings: many(courseOfferings),
}));

export const notificationsRelations = relations(notifications, ({one}) => ({
	user: one(users, {
		fields: [notifications.userId],
		references: [users.id]
	}),
}));

export const courseMaterialsRelations = relations(courseMaterials, ({one}) => ({
	offering: one(courseOfferings, {
		fields: [courseMaterials.offeringId],
		references: [courseOfferings.id]
	}),
	createdBy: one(users, {
		fields: [courseMaterials.createdById],
		references: [users.id]
	}),
}));

export const improvementActionPlansRelations = relations(improvementActionPlans, ({one}) => ({
	offering: one(courseOfferings, {
		fields: [improvementActionPlans.offeringId],
		references: [courseOfferings.id]
	}),
	clo: one(clos, {
		fields: [improvementActionPlans.cloId],
		references: [clos.id]
	}),
	createdBy: one(users, {
		fields: [improvementActionPlans.createdById],
		references: [users.id]
	}),
}));

export const rubricCriteriaRelations = relations(rubricCriteria, ({one, many}) => ({
	item: one(assessmentItems, {
		fields: [rubricCriteria.itemId],
		references: [assessmentItems.id]
	}),
	grades: many(submissionCriterionGrades),
}));

export const submissionCriterionGradesRelations = relations(submissionCriterionGrades, ({one}) => ({
	submission: one(submissions, {
		fields: [submissionCriterionGrades.submissionId],
		references: [submissions.id]
	}),
	criterion: one(rubricCriteria, {
		fields: [submissionCriterionGrades.criterionId],
		references: [rubricCriteria.id]
	}),
}));

export const gradeChangesRelations = relations(gradeChanges, ({one}) => ({
	submission: one(submissions, {
		fields: [gradeChanges.submissionId],
		references: [submissions.id]
	}),
	item: one(assessmentItems, {
		fields: [gradeChanges.itemId],
		references: [assessmentItems.id]
	}),
	actor: one(users, {
		fields: [gradeChanges.actorId],
		references: [users.id]
	}),
}));

export const registrationRequestsRelations = relations(registrationRequests, ({one}) => ({
	department: one(departments, {
		fields: [registrationRequests.departmentId],
		references: [departments.id]
	}),
	program: one(programs, {
		fields: [registrationRequests.programId],
		references: [programs.id]
	}),
	reviewedBy: one(users, {
		fields: [registrationRequests.reviewedById],
		references: [users.id],
		relationName: "registrationRequests_reviewedById_users_id"
	}),
	createdUser: one(users, {
		fields: [registrationRequests.createdUserId],
		references: [users.id],
		relationName: "registrationRequests_createdUserId_users_id"
	}),
}));

export const cloMeasurementCriteriaRelations = relations(cloMeasurementCriteria, ({one}) => ({
	clo: one(clos, {
		fields: [cloMeasurementCriteria.cloId],
		references: [clos.id]
	}),
}));