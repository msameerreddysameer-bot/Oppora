export function buildPublishedOnlyMatch(prefix = ""): Record<string, any> {
  return {
    $or: [
      { [`${prefix}publicationStatus`]: "published" },
      {
        $and: [
          {
            $or: [
              { [`${prefix}publicationStatus`]: { $exists: false } },
              { [`${prefix}publicationStatus`]: null },
            ],
          },
          { [`${prefix}status`]: "active" },
        ],
      },
    ],
  };
}

export function buildDraftOnlyMatch(prefix = ""): Record<string, any> {
  return {
    $or: [
      { [`${prefix}publicationStatus`]: "draft" },
      {
        $and: [
          {
            $or: [
              { [`${prefix}publicationStatus`]: { $exists: false } },
              { [`${prefix}publicationStatus`]: null },
            ],
          },
          { [`${prefix}status`]: { $ne: "active" } },
        ],
      },
    ],
  };
}

/**
 * Computes effective live vs expired conditions from deadline, startDate, and explicit status.
 * An opportunity is expired if explicitly closed/expired OR its deadline is in the past.
 * An opportunity is live if not expired/closed, deadline is in the future (or unset),
 * and startDate has already started (or is unset).
 */
export function buildSourceStatusMatch(
  target: "live" | "expired",
  now: Date = new Date(),
  prefix = ""
): Record<string, any> {
  if (target === "expired") {
    return {
      $or: [
        { [`${prefix}sourceStatus`]: "expired" },
        { [`${prefix}status`]: "closed" },
        { [`${prefix}deadline`]: { $lt: now } },
      ],
    };
  }

  return {
    $and: [
      { [`${prefix}sourceStatus`]: { $ne: "expired" } },
      { [`${prefix}status`]: { $ne: "closed" } },
      {
        $or: [
          { [`${prefix}deadline`]: { $gte: now } },
          { [`${prefix}deadline`]: null },
          { [`${prefix}deadline`]: { $exists: false } },
        ],
      },
      {
        $or: [
          { [`${prefix}startDate`]: { $lte: now } },
          { [`${prefix}startDate`]: null },
          { [`${prefix}startDate`]: { $exists: false } },
        ],
      },
    ],
  };
}

export function isOpportunityPublishedRecord(opp: {
  publicationStatus?: string | null | undefined;
  status?: string | null | undefined;
}): boolean {
  if (opp.publicationStatus === "published") return true;
  if (opp.publicationStatus === "draft") return false;
  return opp.status === "active";
}

export function buildStatsStatusExpressions(now: Date) {
  const isExpiredExpr = {
    $or: [
      { $eq: ["$sourceStatus", "expired"] },
      { $eq: ["$status", "closed"] },
      {
        $and: [
          { $eq: [{ $type: "$deadline" }, "date"] },
          { $lt: ["$deadline", now] },
        ],
      },
    ],
  };

  const isUpcomingExpr = {
    $and: [
      { $eq: [{ $type: "$startDate" }, "date"] },
      { $gt: ["$startDate", now] },
    ],
  };

  const isLiveExpr = {
    $and: [{ $not: [isExpiredExpr] }, { $not: [isUpcomingExpr] }],
  };

  const isPublishedActiveExpr = {
    $or: [
      { $eq: ["$publicationStatus", "published"] },
      {
        $and: [
          { $ne: ["$publicationStatus", "draft"] },
          { $eq: ["$status", "active"] },
        ],
      },
    ],
  };

  return {
    isExpiredExpr,
    isLiveExpr,
    isPublishedActiveExpr,
  };
}
