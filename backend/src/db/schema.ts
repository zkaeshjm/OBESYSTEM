import { pgTable, timestamp, text, integer, uniqueIndex, uuid, boolean, index, foreignKey, date, jsonb, numeric, check, unique, pgEnum } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { randomUUID } from "node:crypto"

// Consolidated application schema. Schema changes are applied with Drizzle Kit push.
const uuidPrimaryKey = () => uuid().defaultRandom().$defaultFn(() => randomUUID()).primaryKey().notNull()

export const approvalStatus = pgEnum("ApprovalStatus", ['PENDING', 'APPROVED', 'REJECTED'])
export const assessmentStatus = pgEnum("AssessmentStatus", ['DRAFT', 'PUBLISHED', 'CLOSED', 'ARCHIVED'])
export const assessmentType = pgEnum("AssessmentType", ['ASSIGNMENT', 'QUIZ', 'MID_EXAM', 'PROJECT', 'FINAL_EXAM', 'LAB', 'PRESENTATION', 'OTHER'])
export const attainmentScope = pgEnum("AttainmentScope", ['CLO', 'PLO'])
export const attainmentStatus = pgEnum("AttainmentStatus", ['MET', 'AT_RISK', 'NOT_MET', 'INSUFFICIENT_DATA'])
export const bloomDomain = pgEnum("BloomDomain", ['COGNITIVE', 'PSYCHOMOTOR', 'AFFECTIVE'])
export const bloomLevel = pgEnum("BloomLevel", ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'])
export const deliveryStatus = pgEnum("DeliveryStatus", ['PENDING', 'DELIVERED', 'FAILED'])
export const enrollmentStatus = pgEnum("EnrollmentStatus", ['ENROLLED', 'DROPPED', 'WITHDRAWN', 'COMPLETED'])
export const gradeState = pgEnum("GradeState", ['GRADED', 'EXCUSED', 'INCOMPLETE'])
export const latePolicy = pgEnum("LatePolicy", ['ACCEPT', 'REJECT', 'MARK_LATE'])
export const notificationType = pgEnum("NotificationType", ['ASSESSMENT_PUBLISHED', 'DEADLINE_APPROACHING', 'GRADE_PUBLISHED', 'ENROLLMENT_CHANGED', 'COURSE_ASSIGNMENT', 'ATTAINMENT_UPDATE', 'IMPROVEMENT_PLAN', 'SYSTEM'])
export const offeringStatus = pgEnum("OfferingStatus", ['PLANNED', 'ACTIVE', 'COMPLETED', 'ARCHIVED'])
export const planStatus = pgEnum("PlanStatus", ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
export const registrationStatus = pgEnum("RegistrationStatus", ['PENDING', 'APPROVED', 'REJECTED'])
export const role = pgEnum("Role", ['ADMIN', 'TUTOR', 'STUDENT'])
export const submissionStatus = pgEnum("SubmissionStatus", ['SUBMITTED', 'LATE', 'GRADED', 'RETURNED'])


export const departments = pgTable("departments", {
	id: uuidPrimaryKey(),
	name: text().notNull(),
	code: text().notNull(),
	hodName: text(),
	contact: text(),
	isActive: boolean().default(true).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	uniqueIndex("departments_code_key").using("btree", table.code.asc().nullsLast()),
]);

export const refreshTokens = pgTable("refresh_tokens", {
	id: uuidPrimaryKey(),
	userId: uuid().notNull(),
	tokenHash: text().notNull(),
	issuedAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	expiresAt: timestamp({ precision: 3, mode: 'date' }).notNull(),
	revokedAt: timestamp({ precision: 3, mode: 'date' }),
	userAgent: text(),
	ip: text(),
}, (table) => [
	uniqueIndex("refresh_tokens_tokenHash_key").using("btree", table.tokenHash.asc().nullsLast()),
	index("refresh_tokens_userId_revokedAt_idx").using("btree", table.userId.asc().nullsLast(), table.revokedAt.asc().nullsLast()),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "refresh_tokens_userId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
]);

export const programs = pgTable("programs", {
	id: uuidPrimaryKey(),
	departmentId: uuid().notNull(),
	name: text().notNull(),
	code: text().notNull(),
	creditHours: integer().notNull(),
	accreditationBody: text(),
	isActive: boolean().default(true).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	uniqueIndex("programs_code_key").using("btree", table.code.asc().nullsLast()),
	index("programs_departmentId_idx").using("btree", table.departmentId.asc().nullsLast()),
	foreignKey({
			columns: [table.departmentId],
			foreignColumns: [departments.id],
			name: "programs_departmentId_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
]);

export const courses = pgTable("courses", {
	id: uuidPrimaryKey(),
	programId: uuid().notNull(),
	code: text().notNull(),
	title: text().notNull(),
	description: text(),
	creditHours: integer().notNull(),
	isActive: boolean().default(true).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	uniqueIndex("courses_programId_code_key").using("btree", table.programId.asc().nullsLast(), table.code.asc().nullsLast()),
	index("courses_programId_idx").using("btree", table.programId.asc().nullsLast()),
	foreignKey({
			columns: [table.programId],
			foreignColumns: [programs.id],
			name: "courses_programId_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
]);

export const semesters = pgTable("semesters", {
	id: uuidPrimaryKey(),
	name: text().notNull(),
	startDate: date({ mode: 'date' }).notNull(),
	endDate: date({ mode: 'date' }).notNull(),
	isActive: boolean().default(false).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	uniqueIndex("semester_one_active").using("btree", table.isActive.asc().nullsLast()).where(sql`("isActive" = true)`),
	uniqueIndex("semesters_name_key").using("btree", table.name.asc().nullsLast()),
]);

export const studentProfiles = pgTable("student_profiles", {
	id: uuidPrimaryKey(),
	userId: uuid().notNull(),
	rollNo: text().notNull(),
	programId: uuid().notNull(),
	batch: text(),
	isActive: boolean().default(true).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	index("student_profiles_programId_idx").using("btree", table.programId.asc().nullsLast()),
	uniqueIndex("student_profiles_rollNo_key").using("btree", table.rollNo.asc().nullsLast()),
	uniqueIndex("student_profiles_userId_key").using("btree", table.userId.asc().nullsLast()),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "student_profiles_userId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.programId],
			foreignColumns: [programs.id],
			name: "student_profiles_programId_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
]);

export const enrollments = pgTable("enrollments", {
	id: uuidPrimaryKey(),
	studentId: uuid().notNull(),
	offeringId: uuid().notNull(),
	status: enrollmentStatus().default('ENROLLED').notNull(),
	enrolledAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	index("enrollments_offeringId_status_idx").using("btree", table.offeringId.asc().nullsLast(), table.status.asc().nullsLast()),
	uniqueIndex("enrollments_studentId_offeringId_key").using("btree", table.studentId.asc().nullsLast(), table.offeringId.asc().nullsLast()),
	foreignKey({
			columns: [table.studentId],
			foreignColumns: [studentProfiles.id],
			name: "enrollments_studentId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.offeringId],
			foreignColumns: [courseOfferings.id],
			name: "enrollments_offeringId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
]);

export const submissions = pgTable("submissions", {
	id: uuidPrimaryKey(),
	assessmentId: uuid().notNull(),
	studentId: uuid().notNull(),
	content: text(),
	attachmentUrl: text(),
	status: submissionStatus().default('SUBMITTED').notNull(),
	submittedAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	isLate: boolean().default(false).notNull(),
	overallFeedback: text(),
	gradedAt: timestamp({ precision: 3, mode: 'date' }),
	returnedAt: timestamp({ precision: 3, mode: 'date' }),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	uniqueIndex("submissions_assessmentId_studentId_key").using("btree", table.assessmentId.asc().nullsLast(), table.studentId.asc().nullsLast()),
	index("submissions_studentId_idx").using("btree", table.studentId.asc().nullsLast()),
	foreignKey({
			columns: [table.assessmentId],
			foreignColumns: [assessments.id],
			name: "submissions_assessmentId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.studentId],
			foreignColumns: [studentProfiles.id],
			name: "submissions_studentId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
]);

export const attainmentPolicies = pgTable("attainment_policies", {
	id: uuidPrimaryKey(),
	name: text().notNull(),
	version: text().notNull(),
	description: text(),
	config: jsonb().notNull(),
	isActive: boolean().default(false).notNull(),
	createdById: uuid().notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
	uniqueIndex("attainment_policies_version_key").using("btree", table.version.asc().nullsLast()),
	uniqueIndex("attainment_policy_one_active").using("btree", table.isActive.asc().nullsLast()).where(sql`("isActive" = true)`),
	foreignKey({
			columns: [table.createdById],
			foreignColumns: [users.id],
			name: "attainment_policies_createdById_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
]);

export const attainmentRuns = pgTable("attainment_runs", {
	id: uuidPrimaryKey(),
	offeringId: uuid().notNull(),
	policyId: uuid().notNull(),
	engineVersion: text().notNull(),
	policyVersion: text().notNull(),
	policySnapshot: jsonb().notNull(),
	reportingPeriod: text().notNull(),
	computedAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	computedById: uuid(),
	isFrozen: boolean().default(false).notNull(),
	frozenAt: timestamp({ precision: 3, mode: 'date' }),
	notes: text(),
}, (table) => [
	index("attainment_runs_offeringId_computedAt_idx").using("btree", table.offeringId.asc().nullsLast(), table.computedAt.asc().nullsLast()),
	foreignKey({
			columns: [table.offeringId],
			foreignColumns: [courseOfferings.id],
			name: "attainment_runs_offeringId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.policyId],
			foreignColumns: [attainmentPolicies.id],
			name: "attainment_runs_policyId_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	foreignKey({
			columns: [table.computedById],
			foreignColumns: [users.id],
			name: "attainment_runs_computedById_fkey"
		}).onUpdate("cascade").onDelete("set null"),
]);

export const cloAttainment = pgTable("clo_attainment", {
	id: uuidPrimaryKey(),
	runId: uuid().notNull(),
	cloId: uuid().notNull(),
	cohortSize: integer().notNull(),
	eligibleCount: integer().notNull(),
	attainedCount: integer().notNull(),
	meanScore: numeric({ precision: 6, scale: 2, mode: 'number' }).notNull(),
	attainmentPct: numeric({ precision: 6, scale: 2, mode: 'number' }).notNull(),
	targetPct: numeric({ precision: 6, scale: 2, mode: 'number' }).notNull(),
	status: attainmentStatus().notNull(),
	missingEvidenceCount: integer().default(0).notNull(),
	evidenceJson: jsonb(),
}, (table) => [
	index("clo_attainment_cloId_idx").using("btree", table.cloId.asc().nullsLast()),
	uniqueIndex("clo_attainment_runId_cloId_key").using("btree", table.runId.asc().nullsLast(), table.cloId.asc().nullsLast()),
	foreignKey({
			columns: [table.runId],
			foreignColumns: [attainmentRuns.id],
			name: "clo_attainment_runId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.cloId],
			foreignColumns: [clos.id],
			name: "clo_attainment_cloId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
]);

export const ploAttainment = pgTable("plo_attainment", {
	id: uuidPrimaryKey(),
	runId: uuid().notNull(),
	ploId: uuid().notNull(),
	attainmentPct: numeric({ precision: 6, scale: 2, mode: 'number' }).notNull(),
	targetPct: numeric({ precision: 6, scale: 2, mode: 'number' }).notNull(),
	status: attainmentStatus().notNull(),
	contributingClos: integer().notNull(),
	weightedCohort: numeric({ precision: 12, scale: 2, mode: 'number' }).notNull(),
	evidenceJson: jsonb(),
}, (table) => [
	index("plo_attainment_ploId_idx").using("btree", table.ploId.asc().nullsLast()),
	uniqueIndex("plo_attainment_runId_ploId_key").using("btree", table.runId.asc().nullsLast(), table.ploId.asc().nullsLast()),
	foreignKey({
			columns: [table.runId],
			foreignColumns: [attainmentRuns.id],
			name: "plo_attainment_runId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.ploId],
			foreignColumns: [plos.id],
			name: "plo_attainment_ploId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
]);

export const auditLogs = pgTable("audit_logs", {
	id: uuidPrimaryKey(),
	actorId: uuid(),
	actorEmail: text(),
	action: text().notNull(),
	entityType: text().notNull(),
	entityId: text(),
	ip: text(),
	userAgent: text(),
	requestId: text(),
	metadata: jsonb(),
	occurredAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
	index("audit_logs_actorId_occurredAt_idx").using("btree", table.actorId.asc().nullsLast(), table.occurredAt.asc().nullsLast()),
	index("audit_logs_entityType_entityId_occurredAt_idx").using("btree", table.entityType.asc().nullsLast(), table.entityId.asc().nullsLast(), table.occurredAt.asc().nullsLast()),
	index("audit_logs_occurredAt_idx").using("btree", table.occurredAt.asc().nullsLast()),
	foreignKey({
			columns: [table.actorId],
			foreignColumns: [users.id],
			name: "audit_logs_actorId_fkey"
		}).onUpdate("cascade").onDelete("set null"),
]);

export const clos = pgTable("clos", {
	id: uuidPrimaryKey(),
	courseId: uuid().notNull(),
	code: text().notNull(),
	description: text().notNull(),
	bloomLevel: bloomLevel().notNull(),
	masteryThreshold: numeric({ precision: 5, scale: 2, mode: 'number' }).default(50).notNull(),
	approvalStatus: approvalStatus().default('PENDING').notNull(),
	createdById: uuid().notNull(),
	approvedById: uuid(),
	approvedAt: timestamp({ precision: 3, mode: 'date' }),
	rejectionNote: text(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
	archivedAt: timestamp({ precision: 3, mode: 'date' }),
}, (table) => [
	index("clos_courseId_approvalStatus_idx").using("btree", table.courseId.asc().nullsLast(), table.approvalStatus.asc().nullsLast()),
	uniqueIndex("clos_courseId_code_key").using("btree", table.courseId.asc().nullsLast(), table.code.asc().nullsLast()),
	foreignKey({
			columns: [table.courseId],
			foreignColumns: [courses.id],
			name: "clos_courseId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.createdById],
			foreignColumns: [users.id],
			name: "clos_createdById_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	foreignKey({
			columns: [table.approvedById],
			foreignColumns: [users.id],
			name: "clos_approvedById_fkey"
		}).onUpdate("cascade").onDelete("set null"),
	check("clo_mastery_threshold_range", sql`("masteryThreshold" >= (0)::numeric) AND ("masteryThreshold" <= (100)::numeric)`),
]);

export const plos = pgTable("plos", {
	id: uuidPrimaryKey(),
	programId: uuid().notNull(),
	code: text().notNull(),
	description: text().notNull(),
	bloomDomain: bloomDomain().notNull(),
	accreditationRef: text(),
	targetAttainment: numeric({ precision: 5, scale: 2, mode: 'number' }).default(65).notNull(),
	isActive: boolean().default(true).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	uniqueIndex("plos_programId_code_key").using("btree", table.programId.asc().nullsLast(), table.code.asc().nullsLast()),
	index("plos_programId_idx").using("btree", table.programId.asc().nullsLast()),
	foreignKey({
			columns: [table.programId],
			foreignColumns: [programs.id],
			name: "plos_programId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	check("plo_target_attainment_range", sql`("targetAttainment" >= (0)::numeric) AND ("targetAttainment" <= (100)::numeric)`),
]);

export const cloPloMappings = pgTable("clo_plo_mappings", {
	id: uuidPrimaryKey(),
	cloId: uuid().notNull(),
	ploId: uuid().notNull(),
	weight: integer().default(3).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
	uniqueIndex("clo_plo_mappings_cloId_ploId_key").using("btree", table.cloId.asc().nullsLast(), table.ploId.asc().nullsLast()),
	index("clo_plo_mappings_ploId_idx").using("btree", table.ploId.asc().nullsLast()),
	foreignKey({
			columns: [table.cloId],
			foreignColumns: [clos.id],
			name: "clo_plo_mappings_cloId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.ploId],
			foreignColumns: [plos.id],
			name: "clo_plo_mappings_ploId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	check("clo_plo_weight_range", sql`(weight >= 1) AND (weight <= 3)`),
]);

export const assessmentItemClos = pgTable("assessment_item_clos", {
	id: uuidPrimaryKey(),
	itemId: uuid().notNull(),
	cloId: uuid().notNull(),
	weight: numeric({ precision: 7, scale: 3, mode: 'number' }).default(1).notNull(),
}, (table) => [
	index("assessment_item_clos_cloId_idx").using("btree", table.cloId.asc().nullsLast()),
	uniqueIndex("assessment_item_clos_itemId_cloId_key").using("btree", table.itemId.asc().nullsLast(), table.cloId.asc().nullsLast()),
	foreignKey({
			columns: [table.itemId],
			foreignColumns: [assessmentItems.id],
			name: "assessment_item_clos_itemId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.cloId],
			foreignColumns: [clos.id],
			name: "assessment_item_clos_cloId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	check("assessment_item_clo_weight_positive", sql`weight > (0)::numeric`),
]);

export const assessmentItems = pgTable("assessment_items", {
	id: uuidPrimaryKey(),
	assessmentId: uuid().notNull(),
	label: text().notNull(),
	prompt: text(),
	maxMarks: numeric({ precision: 7, scale: 2, mode: 'number' }).notNull(),
	position: integer().default(0).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	index("assessment_items_assessmentId_idx").using("btree", table.assessmentId.asc().nullsLast()),
	uniqueIndex("assessment_items_assessmentId_label_key").using("btree", table.assessmentId.asc().nullsLast(), table.label.asc().nullsLast()),
	foreignKey({
			columns: [table.assessmentId],
			foreignColumns: [assessments.id],
			name: "assessment_items_assessmentId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	check("assessment_item_marks_positive", sql`"maxMarks" > (0)::numeric`),
]);

export const users = pgTable("users", {
	id: uuidPrimaryKey(),
	email: text().notNull(),
	passwordHash: text().notNull(),
	name: text().notNull(),
	role: role().notNull(),
	departmentId: uuid(),
	employeeNo: text(),
	isActive: boolean().default(true).notNull(),
	lastLoginAt: timestamp({ precision: 3, mode: 'date' }),
	failedLoginCount: integer().default(0).notNull(),
	lockedUntil: timestamp({ precision: 3, mode: 'date' }),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
	phone: text(),
}, (table) => [
	uniqueIndex("users_email_key").using("btree", table.email.asc().nullsLast()),
	uniqueIndex("users_employeeNo_key").using("btree", table.employeeNo.asc().nullsLast()),
	index("users_role_isActive_idx").using("btree", table.role.asc().nullsLast(), table.isActive.asc().nullsLast()),
	foreignKey({
			columns: [table.departmentId],
			foreignColumns: [departments.id],
			name: "users_departmentId_fkey"
		}).onUpdate("cascade").onDelete("set null"),
]);

export const submissionItemGrades = pgTable("submission_item_grades", {
	id: uuidPrimaryKey(),
	submissionId: uuid().notNull(),
	itemId: uuid().notNull(),
	marks: numeric({ precision: 7, scale: 2, mode: 'number' }).notNull(),
	feedback: text(),
	gradedById: uuid().notNull(),
	gradedAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
	state: gradeState().default('GRADED').notNull(),
}, (table) => [
	index("submission_item_grades_itemId_idx").using("btree", table.itemId.asc().nullsLast()),
	uniqueIndex("submission_item_grades_submissionId_itemId_key").using("btree", table.submissionId.asc().nullsLast(), table.itemId.asc().nullsLast()),
	foreignKey({
			columns: [table.submissionId],
			foreignColumns: [submissions.id],
			name: "submission_item_grades_submissionId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.itemId],
			foreignColumns: [assessmentItems.id],
			name: "submission_item_grades_itemId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.gradedById],
			foreignColumns: [users.id],
			name: "submission_item_grades_gradedById_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	check("grade_marks_nonnegative", sql`marks >= (0)::numeric`),
]);

export const courseOfferings = pgTable("course_offerings", {
	id: uuidPrimaryKey(),
	courseId: uuid().notNull(),
	semesterId: uuid().notNull(),
	tutorId: uuid().notNull(),
	sectionName: text().notNull(),
	status: offeringStatus().default('PLANNED').notNull(),
	reportingPeriod: text(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	uniqueIndex("course_offerings_courseId_semesterId_sectionName_key").using("btree", table.courseId.asc().nullsLast(), table.semesterId.asc().nullsLast(), table.sectionName.asc().nullsLast()),
	index("course_offerings_semesterId_idx").using("btree", table.semesterId.asc().nullsLast()),
	index("course_offerings_tutorId_idx").using("btree", table.tutorId.asc().nullsLast()),
	foreignKey({
			columns: [table.courseId],
			foreignColumns: [courses.id],
			name: "course_offerings_courseId_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	foreignKey({
			columns: [table.semesterId],
			foreignColumns: [semesters.id],
			name: "course_offerings_semesterId_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	foreignKey({
			columns: [table.tutorId],
			foreignColumns: [users.id],
			name: "course_offerings_tutorId_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	check("offering_section_name_present", sql`length(TRIM(BOTH FROM "sectionName")) > 0`),
]);

export const notifications = pgTable("notifications", {
	id: uuidPrimaryKey(),
	userId: uuid().notNull(),
	type: notificationType().default('SYSTEM').notNull(),
	title: text().notNull(),
	body: text().notNull(),
	link: text(),
	readAt: timestamp({ precision: 3, mode: 'date' }),
	deliveryStatus: deliveryStatus().default('PENDING').notNull(),
	deliveredAt: timestamp({ precision: 3, mode: 'date' }),
	deliveryError: text(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	dedupeKey: text(),
}, (table) => [
	uniqueIndex("notifications_dedupeKey_key").using("btree", table.dedupeKey.asc().nullsLast()),
	index("notifications_deliveryStatus_idx").using("btree", table.deliveryStatus.asc().nullsLast()),
	index("notifications_userId_readAt_createdAt_idx").using("btree", table.userId.asc().nullsLast(), table.readAt.asc().nullsLast(), table.createdAt.asc().nullsLast()),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "notifications_userId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	check("notification_delivered_fields", sql`("deliveryStatus" <> 'DELIVERED'::"DeliveryStatus") OR ("deliveredAt" IS NOT NULL)`),
]);

export const assessments = pgTable("assessments", {
	id: uuidPrimaryKey(),
	offeringId: uuid().notNull(),
	title: text().notNull(),
	type: assessmentType().notNull(),
	instructions: text(),
	maxMarks: numeric({ precision: 7, scale: 2, mode: 'number' }).notNull(),
	dueAt: timestamp({ precision: 3, mode: 'date' }),
	publishedAt: timestamp({ precision: 3, mode: 'date' }),
	resultsPublishedAt: timestamp({ precision: 3, mode: 'date' }),
	status: assessmentStatus().default('DRAFT').notNull(),
	createdById: uuid().notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
	latePolicy: latePolicy().default('MARK_LATE').notNull(),
	passingMarks: numeric({ precision: 7, scale: 2, mode: 'number' }),
	submissionFormat: text(),
}, (table) => [
	index("assessments_offeringId_status_idx").using("btree", table.offeringId.asc().nullsLast(), table.status.asc().nullsLast()),
	foreignKey({
			columns: [table.offeringId],
			foreignColumns: [courseOfferings.id],
			name: "assessments_offeringId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.createdById],
			foreignColumns: [users.id],
			name: "assessments_createdById_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	check("assessment_marks_positive", sql`"maxMarks" > (0)::numeric`),
]);

export const courseMaterials = pgTable("course_materials", {
	id: uuidPrimaryKey(),
	offeringId: uuid().notNull(),
	title: text().notNull(),
	description: text(),
	url: text().notNull(),
	isPublished: boolean().default(false).notNull(),
	createdById: uuid().notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	index("course_materials_offeringId_isPublished_idx").using("btree", table.offeringId.asc().nullsLast(), table.isPublished.asc().nullsLast()),
	foreignKey({
			columns: [table.offeringId],
			foreignColumns: [courseOfferings.id],
			name: "course_materials_offeringId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.createdById],
			foreignColumns: [users.id],
			name: "course_materials_createdById_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	check("course_material_url_http", sql`url ~ '^https?://'::text`),
	check("course_material_title_present", sql`length(TRIM(BOTH FROM title)) > 0`),
]);

export const improvementActionPlans = pgTable("improvement_action_plans", {
	id: uuidPrimaryKey(),
	offeringId: uuid().notNull(),
	cloId: uuid(),
	createdById: uuid().notNull(),
	title: text().notNull(),
	description: text().notNull(),
	status: planStatus().default('OPEN').notNull(),
	dueDate: date({ mode: 'date' }),
	evaluation: text(),
	evaluatedAt: timestamp({ precision: 3, mode: 'date' }),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
	followUp: text(),
	gapDescription: text(),
}, (table) => [
	index("improvement_action_plans_offeringId_status_idx").using("btree", table.offeringId.asc().nullsLast(), table.status.asc().nullsLast()),
	foreignKey({
			columns: [table.offeringId],
			foreignColumns: [courseOfferings.id],
			name: "improvement_action_plans_offeringId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.cloId],
			foreignColumns: [clos.id],
			name: "improvement_action_plans_cloId_fkey"
		}).onUpdate("cascade").onDelete("set null"),
	foreignKey({
			columns: [table.createdById],
			foreignColumns: [users.id],
			name: "improvement_action_plans_createdById_fkey"
		}).onUpdate("cascade").onDelete("restrict"),
	check("plan_description_present", sql`length(TRIM(BOTH FROM description)) > 0`),
]);

export const rubricCriteria = pgTable("rubric_criteria", {
	id: uuidPrimaryKey(),
	itemId: uuid().notNull(),
	label: text().notNull(),
	description: text(),
	maxMarks: numeric({ precision: 7, scale: 2, mode: 'number' }).notNull(),
	position: integer().default(0).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().notNull(),
}, (table) => [
	index("rubric_criteria_itemId_idx").using("btree", table.itemId.asc().nullsLast()),
	foreignKey({
			columns: [table.itemId],
			foreignColumns: [assessmentItems.id],
			name: "rubric_criteria_itemId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	unique("rubric_criteria_itemId_label_key").on(table.itemId, table.label),
	check("rubric_criteria_max_marks_positive", sql`"maxMarks" > (0)::numeric`),
]);

export const submissionCriterionGrades = pgTable("submission_criterion_grades", {
	id: uuidPrimaryKey(),
	submissionId: uuid().notNull(),
	criterionId: uuid().notNull(),
	marks: numeric({ precision: 7, scale: 2, mode: 'number' }).notNull(),
	feedback: text(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	index("submission_criterion_grades_criterionId_idx").using("btree", table.criterionId.asc().nullsLast()),
	foreignKey({
			columns: [table.submissionId],
			foreignColumns: [submissions.id],
			name: "submission_criterion_grades_submissionId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.criterionId],
			foreignColumns: [rubricCriteria.id],
			name: "submission_criterion_grades_criterionId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	unique("submission_criterion_grades_submissionId_criterionId_key").on(table.criterionId, table.submissionId),
	check("submission_criterion_marks_nonnegative", sql`marks >= (0)::numeric`),
]);

export const gradeChanges = pgTable("grade_changes", {
	id: uuidPrimaryKey(),
	submissionId: uuid().notNull(),
	itemId: uuid(),
	actorId: uuid(),
	previousMarks: numeric({ precision: 7, scale: 2, mode: 'number' }),
	newMarks: numeric({ precision: 7, scale: 2, mode: 'number' }).notNull(),
	reason: text(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
	index("grade_changes_itemId_idx").using("btree", table.itemId.asc().nullsLast()),
	index("grade_changes_submissionId_createdAt_idx").using("btree", table.submissionId.asc().nullsLast(), table.createdAt.asc().nullsLast()),
	foreignKey({
			columns: [table.submissionId],
			foreignColumns: [submissions.id],
			name: "grade_changes_submissionId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
			columns: [table.itemId],
			foreignColumns: [assessmentItems.id],
			name: "grade_changes_itemId_fkey"
		}).onUpdate("cascade").onDelete("set null"),
	foreignKey({
			columns: [table.actorId],
			foreignColumns: [users.id],
			name: "grade_changes_actorId_fkey"
		}).onUpdate("cascade").onDelete("set null"),
]);

export const registrationRequests = pgTable("registration_requests", {
	id: uuidPrimaryKey(),
	name: text().notNull(),
	email: text().notNull(),
	passwordHash: text().notNull(),
	role: role().notNull(),
	departmentId: uuid(),
	employeeNo: text(),
	rollNo: text(),
	programId: uuid(),
	batch: text(),
	status: registrationStatus().default('PENDING').notNull(),
	decisionNote: text(),
	reviewedById: uuid(),
	reviewedAt: timestamp({ precision: 3, mode: 'date' }),
	createdUserId: uuid(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
	uniqueIndex("registration_requests_email_pending_key").using("btree", table.email.asc().nullsLast()).where(sql`(status = 'PENDING'::"RegistrationStatus")`),
	index("registration_requests_email_status_idx").using("btree", table.email.asc().nullsLast(), table.status.asc().nullsLast()),
	index("registration_requests_status_createdAt_idx").using("btree", table.status.asc().nullsLast(), table.createdAt.asc().nullsLast()),
	foreignKey({
			columns: [table.departmentId],
			foreignColumns: [departments.id],
			name: "registration_requests_departmentId_fkey"
		}).onUpdate("cascade").onDelete("set null"),
	foreignKey({
			columns: [table.programId],
			foreignColumns: [programs.id],
			name: "registration_requests_programId_fkey"
		}).onUpdate("cascade").onDelete("set null"),
	foreignKey({
			columns: [table.reviewedById],
			foreignColumns: [users.id],
			name: "registration_requests_reviewedById_fkey"
		}).onUpdate("cascade").onDelete("set null"),
	foreignKey({
			columns: [table.createdUserId],
			foreignColumns: [users.id],
			name: "registration_requests_createdUserId_fkey"
		}).onUpdate("cascade").onDelete("set null"),
]);

export const cloMeasurementCriteria = pgTable("clo_measurement_criteria", {
	id: uuidPrimaryKey(),
	cloId: uuid().notNull(),
	statement: text().notNull(),
	weight: integer().default(1).notNull(),
	position: integer().default(0).notNull(),
	createdAt: timestamp({ precision: 3, mode: 'date' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	updatedAt: timestamp({ precision: 3, mode: 'date' }).defaultNow().$onUpdate(() => new Date()).notNull(),
	supersededAt: timestamp({ precision: 3, mode: 'date' }),
}, (table) => [
	index("clo_measurement_criteria_cloId_idx").using("btree", table.cloId.asc().nullsLast()),
	index("clo_measurement_criteria_cloId_supersededAt_position_idx").using("btree", table.cloId.asc().nullsLast(), table.supersededAt.asc().nullsLast(), table.position.asc().nullsLast()),
	foreignKey({
			columns: [table.cloId],
			foreignColumns: [clos.id],
			name: "clo_measurement_criteria_cloId_fkey"
		}).onUpdate("cascade").onDelete("cascade"),
]);

export type Role = (typeof role.enumValues)[number];
export type ApprovalStatus = (typeof approvalStatus.enumValues)[number];
export type AssessmentType = (typeof assessmentType.enumValues)[number];
export type AssessmentStatus = (typeof assessmentStatus.enumValues)[number];
export type GradeState = (typeof gradeState.enumValues)[number];
export type NotificationType = (typeof notificationType.enumValues)[number];
export type User = typeof users.$inferSelect;
export type RegistrationRequest = typeof registrationRequests.$inferSelect;
export type CourseOffering = typeof courseOfferings.$inferSelect;
