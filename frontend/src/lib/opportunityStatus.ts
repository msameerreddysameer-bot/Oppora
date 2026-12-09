export type EffectiveOpportunityState =
  "live" | "closing-soon" | "upcoming" | "expired";

export interface OpportunityDisplayStatus {
  state: EffectiveOpportunityState;
  label: string;
  adminLabel: string;
  isExpired: boolean;
  isUpcoming: boolean;
  isLive: boolean;
  badgeClass: string;
  adminBadgeClass: string;
  dotClass: string;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function parseDateMs(value?: string | Date | null): number | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Computes the real-time display status of an opportunity from its startDate,
 * deadline, and explicit backend closure flags.
 */
export function getOpportunityDisplayStatus(
  opp: {
    sourceStatus?: string | null;
    status?: string | null;
    startDate?: string | Date | null;
    deadline?: string | Date | null;
  },
  nowMs: number = Date.now()
): OpportunityDisplayStatus {
  const deadlineMs = parseDateMs(opp.deadline);
  const startDateMs = parseDateMs(opp.startDate);

  const isExplicitlyClosed =
    opp.sourceStatus === "expired" ||
    opp.status === "closed" ||
    opp.status === "expired" ||
    opp.sourceStatus === "closed";

  const isDeadlinePassed = deadlineMs !== null && deadlineMs < nowMs;

  if (isExplicitlyClosed || isDeadlinePassed) {
    return {
      state: "expired",
      label: "Expired",
      adminLabel: "Closed / Expired",
      isExpired: true,
      isUpcoming: false,
      isLive: false,
      badgeClass:
        "bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300",
      adminBadgeClass: "bg-rose-500/10 text-rose-300 ring-1 ring-rose-500/20",
      dotClass: "bg-rose-400",
    };
  }

  if (startDateMs !== null && startDateMs > nowMs) {
    return {
      state: "upcoming",
      label: "Upcoming",
      adminLabel: "Upcoming",
      isExpired: false,
      isUpcoming: true,
      isLive: false,
      badgeClass:
        "bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300",
      adminBadgeClass:
        "bg-indigo-500/10 text-indigo-300 ring-1 ring-indigo-500/20",
      dotClass: "bg-indigo-400",
    };
  }

  if (deadlineMs !== null && deadlineMs - nowMs <= SEVEN_DAYS_MS) {
    return {
      state: "closing-soon",
      label: "Closing soon",
      adminLabel: "Live (Closing Soon)",
      isExpired: false,
      isUpcoming: false,
      isLive: true,
      badgeClass:
        "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
      adminBadgeClass:
        "bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/20",
      dotClass: "bg-emerald-400",
    };
  }

  return {
    state: "live",
    label: "Open",
    adminLabel: "Live",
    isExpired: false,
    isUpcoming: false,
    isLive: true,
    badgeClass:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
    adminBadgeClass:
      "bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/20",
    dotClass: "bg-emerald-400",
  };
}

const CATEGORY_DISPLAY_MAP: Record<string, string> = {
  scholarship: "Scholarship",
  intership: "Internship",
  internship: "Internship",
  hackathon: "Hackathon",
  competition: "Competition",
  fellowship: "Fellowship",
  research: "Research",
  "open-source": "Open Source",
  "open source": "Open Source",
  workshop: "Workshop",
};

export function formatCategoryLabel(category?: string): string {
  const normalized = (category || "").trim().toLowerCase();
  if (!normalized) return "Opportunity";
  return (
    CATEGORY_DISPLAY_MAP[normalized] ||
    normalized.charAt(0).toUpperCase() + normalized.slice(1)
  );
}

const ORG_TYPE_DISPLAY_MAP: Record<string, string> = {
  all: "All Organisations",
  government: "Government",
  private: "Private",
  university: "University",
  ngo: "NGO",
  "start-up": "Start-up",
  "non-profit": "Non-Profit",
  "international-organisation": "International Organisation",
};

export function formatOrganizationTypeLabel(orgType?: string): string {
  const normalized = (orgType || "").trim().toLowerCase();
  if (!normalized) return "";
  return ORG_TYPE_DISPLAY_MAP[normalized] || orgType || "";
}
