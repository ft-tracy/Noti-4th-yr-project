// Subscription plans and their limits. Prices are in Kenya shillings.
// Imported by both the browser and the server, so it must stay free of side effects.
import type { BillingCycle, Db, PlanTier, Subscription } from "./types";

export interface Plan {
  tier: PlanTier;
  name: string;
  tagline: string;
  monthlyKes: number;
  termlyKes: number;
  maxTutors: number;
  maxStudents: number;
  parentLinking: boolean;
  scheduling: boolean;
  reports: boolean;
  features: string[];
}

export const PLANS: Record<PlanTier, Plan> = {
  starter: {
    tier: "starter", name: "Starter", tagline: "Try Noti with a few learners",
    monthlyKes: 0, termlyKes: 0, maxTutors: 1, maxStudents: 5,
    parentLinking: false, scheduling: false, reports: false,
    features: ["1 tutor", "Up to 5 students", "Lesson notes and signing", "Goals, homework and growth tree"],
  },
  tutor: {
    tier: "tutor", name: "Tutor", tagline: "For a private tutor with a full studio",
    monthlyKes: 800, termlyKes: 2000, maxTutors: 1, maxStudents: Number.POSITIVE_INFINITY,
    parentLinking: true, scheduling: true, reports: false,
    features: ["1 tutor", "Unlimited students", "Parent linking", "Scheduling and attendance", "Tuition invoices"],
  },
  school: {
    tier: "school", name: "School", tagline: "For a music school with several tutors",
    monthlyKes: 4500, termlyKes: 11500, maxTutors: 10, maxStudents: 150,
    parentLinking: true, scheduling: true, reports: true,
    features: ["Up to 10 tutors", "Up to 150 students", "Everything in Tutor", "School owner reports and activity log"],
  },
};

export const PLAN_ORDER: PlanTier[] = ["starter", "tutor", "school"];
/** A term is three months. */
export const PERIOD_DAYS: Record<BillingCycle, number> = { monthly: 30, termly: 90 };
export const DAY_MS = 24 * 60 * 60 * 1000;

export function planPriceKes(tier: PlanTier, cycle: BillingCycle): number {
  return cycle === "monthly" ? PLANS[tier].monthlyKes : PLANS[tier].termlyKes;
}

export function activeSubscription(db: Db, schoolId: string, now: number): Subscription | undefined {
  return db.subscriptions.find((s) => s.schoolId === schoolId && s.expiresAt > now);
}

/** The plan in force right now; a lapsed subscription falls back to Starter. */
export function activePlan(db: Db, schoolId: string, now: number): Plan {
  return PLANS[activeSubscription(db, schoolId, now)?.tier ?? "starter"];
}

export function schoolUsage(db: Db, schoolId: string) {
  const classIds = new Set(db.classes.filter((c) => c.schoolId === schoolId).map((c) => c.id));
  const studentIds = new Set(db.enrolments.filter((e) => classIds.has(e.classId)).map((e) => e.studentId));
  const tutors = db.users.filter((u) => u.schoolId === schoolId && u.role === "teacher").length;
  return { tutors, students: studentIds.size, studentIds };
}

export const formatKes = (n: number) => `KES ${n.toLocaleString("en-KE")}`;
