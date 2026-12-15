// Domain model for Noti. Mirrors the reconciled schema (Implementation Plan §3.1)
// so the in-browser store can later be swapped for PostgreSQL tables one-to-one.
export type Role = "teacher" | "student" | "parent" | "admin";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  schoolId: string;
  passwordHash: string;
  salt: string;
  createdAt: number;
}

export interface School { id: string; name: string }

export interface ClassGroup {
  id: string;
  schoolId: string;
  teacherId: string;
  name: string;
  instrument: string;
  context: "private" | "school";
  termFeeKes: number;
}

export interface Enrolment { classId: string; studentId: string }

export interface ProgressNote {
  id: string;
  classId: string;
  teacherId: string;
  studentId: string;
  title: string;
  body: string;
  status: "sent" | "withdrawn";
  createdAt: number;
  editedAt?: number | undefined;
}

export interface Signature { id: string; noteId: string; signerId: string; signedAt: number }

export interface Goal {
  id: string;
  studentId: string;
  teacherId: string;
  title: string;
  startDate: string; // yyyy-mm-dd
  targetDate: string;
  achieved: boolean;
}

export interface Homework {
  id: string;
  studentId: string;
  teacherId: string;
  title: string;
  dueDate: string;
  noteId?: string | undefined;
  goalId?: string | undefined;
  completedAt?: number | undefined;
}

export interface LinkCode {
  code: string;
  studentId: string;
  issuedBy: string;
  expiresAt: number;
  usedAt?: number | undefined;
  usedBy?: string | undefined;
}

export interface ParentLink { parentId: string; studentId: string; verifiedAt: number }

export interface LessonSlot {
  id: string;
  teacherId: string;
  classId: string;
  start: number;
  durationMin: number;
  bookedBy?: string | undefined;
}

export type AttendanceStatus = "present" | "absent" | "excused";
export interface Attendance {
  id: string;
  slotId: string;
  studentId: string;
  status: AttendanceStatus;
  markedBy: string;
  markedAt: number;
}

export type RepertoireStatus = "learning" | "polishing" | "mastered";
export interface RepertoireItem {
  id: string;
  studentId: string;
  title: string;
  composer: string;
  grade: string;
  status: RepertoireStatus;
}

export interface AuditEvent {
  id: string;
  at: number;
  actorId: string;
  action: string;
  targetId: string;
}

export type PlanTier = "starter" | "tutor" | "school";
export type PaidTier = Exclude<PlanTier, "starter">;
export type BillingCycle = "monthly" | "termly";

/** The plan a school (or independent tutor) has paid for. No row, or an expired row, means Starter. */
export interface Subscription {
  schoolId: string;
  tier: PaidTier;
  cycle: BillingCycle;
  startedAt: number;
  expiresAt: number;
}

export interface TuitionInvoice {
  id: string;
  schoolId: string;
  classId: string;
  studentId: string;
  issuedBy: string;
  description: string;
  amountKes: number;
  dueDate: string;
  status: "unpaid" | "paid" | "cancelled";
  createdAt: number;
  paidAt?: number | undefined;
  paidMethod?: "online" | "manual" | undefined;
  paymentId?: string | undefined;
}

export interface Payment {
  id: string;
  reference: string;
  schoolId: string;
  payerId: string;
  kind: "subscription" | "tuition";
  amountKes: number;
  status: "pending" | "paid" | "failed";
  createdAt: number;
  paidAt?: number | undefined;
  channel?: string | undefined;
  tier?: PaidTier | undefined;
  cycle?: BillingCycle | undefined;
  invoiceId?: string | undefined;
}

export interface Db {
  version: 2;
  schools: School[];
  users: User[];
  classes: ClassGroup[];
  enrolments: Enrolment[];
  notes: ProgressNote[];
  signatures: Signature[];
  goals: Goal[];
  homework: Homework[];
  linkCodes: LinkCode[];
  parentLinks: ParentLink[];
  slots: LessonSlot[];
  attendance: Attendance[];
  repertoire: RepertoireItem[];
  subscriptions: Subscription[];
  invoices: TuitionInvoice[];
  payments: Payment[];
  audit: AuditEvent[];
  failedAttempts: { key: string; at: number }[];
}
