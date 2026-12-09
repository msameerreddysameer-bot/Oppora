import mongoose from "mongoose";
import { asyncHandler } from "../utils/asyncHandler.ts";
import {
  createOpportunitySchema,
  editOpportunitySchema,
  getOpportunitiesBystatusSchema,
  OpportunityCategoryArray,
  searchOpportunitySchema,
} from "./opportunity.validation.ts";
import { ApiError } from "../utils/ApiError.ts";
import { Opportunity } from "./opportunity.model.ts";
import { ApiResponse } from "../utils/ApiResponse.ts";
import { isValidObjectId } from "mongoose";
import { count } from "node:console";
import { uploadOnCloudinary } from "../utils/cloudinary.ts";
import { sendOpportunityPublishedEmails } from "../utils/email.service.ts";
import {
  buildDraftOnlyMatch,
  buildPublishedOnlyMatch,
  buildSourceStatusMatch,
  buildStatsStatusExpressions,
  isOpportunityPublishedRecord,
} from "./opportunityStatus.ts";

const createOpportunity = asyncHandler(async (req, res) => {
  const validateData = createOpportunitySchema.safeParse(req.body ?? {});

  if (!validateData.success) {
    throw new ApiError(
      400,
      validateData.error?.issues[0]?.message || "Validation failed"
    );
  }

  const {
    category,
    title,
    description,
    organization,
    organizationType,
    requiredDocuments,
    startDate,
    deadline,
    officialSourceUrl,
    eligibility,
    eligibilitySummary,
    benefitsSummary,
    location,
    sourceStatus,
    applicationUrl,
    educationLevel,
    benefits,
    gender,
    status,
    publicationStatus,
  } = validateData.data;

  const resolvedPublicationStatus =
    publicationStatus ?? (status === "active" ? "published" : "draft");
  const resolvedStatus =
    status ?? (resolvedPublicationStatus === "published" ? "active" : "draft");
  const shouldNotifyOnCreate = resolvedPublicationStatus === "published";

  if (startDate && deadline && deadline < startDate) {
    throw new ApiError(
      400,
      "Application deadline cannot be earlier than start date"
    );
  }

  const organizationLogoLocalPath = req?.file?.path;
  let resolvedLogoUrl = "";

  if (organizationLogoLocalPath) {
    const organizationLogo = await uploadOnCloudinary(
      organizationLogoLocalPath
    );

    if (!organizationLogo) {
      throw new ApiError(
        500,
        "something went wrong while uploading to cloudinary"
      );
    }

    resolvedLogoUrl = organizationLogo.secure_url;
  } else if (
    typeof req.body?.organizationLogoUrl === "string" &&
    req.body.organizationLogoUrl.trim() &&
    !req.body.organizationLogoUrl.startsWith("data:")
  ) {
    resolvedLogoUrl = req.body.organizationLogoUrl.trim();
  } else if (shouldNotifyOnCreate) {
    throw new ApiError(400, "Organization logo is required");
  }

  const effectiveSourceStatus =
    deadline && deadline < new Date() ? "expired" : sourceStatus;

  const opportunity = await Opportunity.create({
    organizationLogo: resolvedLogoUrl,
    category,
    title,
    description,
    organization,
    organizationType,
    requiredDocuments,
    startDate,
    deadline,
    officialSourceUrl,
    eligibility,
    eligibilitySummary,
    benefitsSummary,
    location,
    sourceStatus: effectiveSourceStatus,
    applicationUrl,
    benefits,
    educationLevel,
    lastVerifiedAt: new Date(),
    createdBy: (req as any).user._id,
    gender,
    status: resolvedStatus,
    publicationStatus: resolvedPublicationStatus,
    ...(shouldNotifyOnCreate ? { notificationSentAt: new Date() } : {}),
  });

  if (!opportunity) {
    throw new ApiError(500, "Failed to create opportunity");
  }

  if (shouldNotifyOnCreate) {
    void sendOpportunityPublishedEmails(opportunity).catch((err) => {
      console.error(
        "[Create Opportunity Notification Error]:",
        err?.message || err
      );
    });
  }

  res
    .status(201)
    .json(
      new ApiResponse(201, opportunity, "Opportunity created successfully")
    );
});

const editOpportunity = asyncHandler(async (req, res) => {
  const validateData = editOpportunitySchema.safeParse(req.body ?? {});

  const { id } = req.params;

  if (!validateData.success) {
    throw new ApiError(
      400,
      validateData.error?.issues[0]?.message || "Validation failed"
    );
  }

  if (!isValidObjectId(id)) {
    throw new ApiError(400, "Invalid opportunity ID");
  }

  const existingOpportunity = await Opportunity.findById(id);
  if (!existingOpportunity) {
    throw new ApiError(404, "Opportunity not found");
  }

  const effectiveStartDate =
    validateData.data.startDate ?? existingOpportunity.startDate;
  const effectiveDeadline =
    validateData.data.deadline ?? existingOpportunity.deadline;
  if (
    (validateData.data.startDate || validateData.data.deadline) &&
    effectiveStartDate &&
    effectiveDeadline &&
    new Date(effectiveDeadline) < new Date(effectiveStartDate)
  ) {
    throw new ApiError(
      400,
      "Application deadline cannot be earlier than start date"
    );
  }

  const updateFields: Record<string, any> = {
    ...validateData.data,
    lastVerifiedAt: new Date(),
  };

  if (validateData.data.deadline && !validateData.data.sourceStatus) {
    updateFields.sourceStatus =
      validateData.data.deadline < new Date() ? "expired" : "live";
  }

  if (req.file) {
    const organizationLogoLocalPath = req.file?.path;

    if (!organizationLogoLocalPath) {
      throw new ApiError(400, "Organization logo file is required");
    }

    const organizationLogo = await uploadOnCloudinary(
      organizationLogoLocalPath
    );

    if (!organizationLogo) {
      throw new ApiError(
        500,
        "something went wrong while uploading to cloudinary"
      );
    }

    updateFields.organizationLogo = organizationLogo.secure_url;
  }

  const wasAlreadyPublished =
    existingOpportunity.publicationStatus === "published" ||
    (!existingOpportunity.publicationStatus &&
      existingOpportunity.status === "active") ||
    Boolean(existingOpportunity.notificationSentAt);

  const isPublishingDraftForFirstTime =
    !wasAlreadyPublished && validateData.data.publicationStatus === "published";

  let opportunity = null;
  let shouldNotifyOnPublish = false;

  if (isPublishingDraftForFirstTime) {
    opportunity = await Opportunity.findOneAndUpdate(
      {
        _id: id,
        $or: [
          { notificationSentAt: null },
          { notificationSentAt: { $exists: false } },
        ],
      },
      {
        $set: {
          ...updateFields,
          notificationSentAt: new Date(),
        },
      },
      {
        returnDocument: "after",
        runValidators: false,
      }
    );

    if (opportunity) {
      shouldNotifyOnPublish = true;
    }
  }

  if (!opportunity) {
    opportunity = await Opportunity.findByIdAndUpdate(
      id,
      {
        $set: updateFields,
      },
      {
        returnDocument: "after",
        runValidators: false,
      }
    );
  }

  if (!opportunity) {
    throw new ApiError(404, "Opportunity not found");
  }

  if (shouldNotifyOnPublish) {
    void sendOpportunityPublishedEmails(opportunity).catch((err) => {
      console.error(
        "[Publish Opportunity Notification Error]:",
        err?.message || err
      );
    });
  }

  res
    .status(200)
    .json(
      new ApiResponse(200, opportunity, "Opportunity updated successfully")
    );
});

const deleteOpportunity = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!isValidObjectId(id)) {
    throw new ApiError(400, "Invalid opportunity ID");
  }

  const deletedOpportunity = await Opportunity.findByIdAndDelete(id);

  if (!deletedOpportunity) {
    throw new ApiError(404, "Opportunity not found");
  }

  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        deletedOpportunity,
        "Opportunity deleted successfully"
      )
    );
});

const searchAndFilterOpportunity = asyncHandler(async (req, res) => {
  const validateData = searchOpportunitySchema.safeParse(req.query);

  if (!validateData.success) {
    throw new ApiError(
      400,
      validateData.error?.issues[0]?.message || "Validation failed"
    );
  }

  const {
    queryTerm,
    page = 1,
    limit = 10,
    category,
    sourceStatus,
    organizationType,
    educationLevel,
    gender,
    status,
    publicationStatus,
  } = validateData.data;

  const skip = (page - 1) * limit;
  const isAdminUser = (req as any).user?.role === "admin";
  const now = new Date();
  const trimmedQuery = queryTerm?.trim() || "";
  const useAtlasSearch = trimmedQuery.length > 0;
  const normalizedCategory = category
    ? category.toLowerCase() === "internship"
      ? "intership"
      : category
    : undefined;

  const pipeline: any[] = [];
  const matchClauses: Record<string, any>[] = [];

  if (useAtlasSearch) {
    const mustClauses: any[] = [
      {
        text: {
          query: trimmedQuery,
          path: [
            "title",
            "description",
            "organizationType",
            "eligibility",
            "organization",
            "benefits",
          ],
          fuzzy: {
            maxEdits: 1,
            prefixLength: 1,
          },
        },
      },
    ];
    const filterClauses: any[] = [];

    if (normalizedCategory) {
      filterClauses.push({
        phrase: {
          query: normalizedCategory,
          path: "category",
        },
      });
    }
    if (educationLevel) {
      filterClauses.push({
        phrase: {
          query: educationLevel,
          path: "educationLevel",
        },
      });
    }
    if (gender) {
      filterClauses.push({
        phrase: {
          query: gender,
          path: "gender",
        },
      });
    }
    if (organizationType && organizationType.length > 0) {
      filterClauses.push({
        compound: {
          should: organizationType.map((orgType) => ({
            phrase: {
              query: orgType,
              path: "organizationType",
            },
          })),
          minimumShouldMatch: 1,
        },
      });
    }

    pipeline.push({
      $search: {
        index: "search_opportunities",
        compound: {
          must: mustClauses,
          ...(filterClauses.length > 0 ? { filter: filterClauses } : {}),
        },
      },
    });
  } else {
    if (normalizedCategory) {
      matchClauses.push(
        normalizedCategory === "intership"
          ? { category: { $in: ["intership", "internship"] } }
          : { category: normalizedCategory }
      );
    }
    if (educationLevel) {
      matchClauses.push({ educationLevel });
    }
    if (gender) {
      matchClauses.push({ gender });
    }
    if (organizationType && organizationType.length > 0) {
      matchClauses.push({ organizationType: { $in: organizationType } });
    }
  }

  // Enforce publication visibility and date-based live/expired rules accurately
  if (!isAdminUser) {
    matchClauses.push(buildPublishedOnlyMatch());
  } else {
    if (publicationStatus === "published") {
      matchClauses.push(buildPublishedOnlyMatch());
    } else if (publicationStatus === "draft") {
      matchClauses.push(buildDraftOnlyMatch());
    }
    if (status) {
      matchClauses.push({ status });
    }
  }

  if (sourceStatus) {
    matchClauses.push(buildSourceStatusMatch(sourceStatus, now));
  }

  if (matchClauses.length > 0) {
    pipeline.push({
      $match:
        matchClauses.length === 1 ? matchClauses[0] : { $and: matchClauses },
    });
  }

  if (!useAtlasSearch) {
    pipeline.push({
      $sort: {
        updatedAt: -1,
        createdAt: -1,
        _id: -1,
      },
    });
  }

  pipeline.push({
    $facet: {
      totalCount: [{ $count: "count" }],

      paginatedResults: [
        {
          $skip: skip,
        },
        {
          $limit: limit,
        },
        {
          $project: {
            _v: 0,
            ...(useAtlasSearch ? { score: { $meta: "searchScore" } } : {}),
          },
        },
      ],
    },
  } as any);

  const [results] = await Opportunity.aggregate(pipeline);

  const paginatedResults = (results as any).paginatedResults || [];

  res.status(200).json(
    new ApiResponse(
      200,
      {
        results: paginatedResults,
        page,
        limit,
        totalResults: (results as any).totalCount?.[0]?.count || 0,
      },
      "search results fetched successfully"
    )
  );
});

const getOpportunitiesBystatus = asyncHandler(async (req, res) => {
  const validateData = getOpportunitiesBystatusSchema.safeParse({
    status: req.params.status,
    page: req.query.page,
    limit: req.query.limit,
  });

  if (!validateData.success) {
    throw new ApiError(
      401,
      validateData.error?.issues[0]?.message || "validation failed"
    );
  }

  const { status, page = 1, limit = 10 } = validateData.data;
  const skip = (page - 1) * limit;

  const opportunities = await Opportunity.find({ status: status })
    .sort({ updatedAt: -1, createdAt: -1, _id: -1 })
    .skip(skip)
    .limit(limit);

  const totalResults = await Opportunity.countDocuments({ status: status });

  res.status(200).json(
    new ApiResponse(
      200,
      {
        results: opportunities,
        page,
        limit,
        totalResults,
      },
      "opportunites based on status fetched successfully"
    )
  );
});

const getOpportunitiesById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!id) {
    throw new ApiError(400, "Opportunity ID is required");
  }

  if (!isValidObjectId(id)) {
    throw new ApiError(400, "Invalid opportunity ID");
  }

  const opportunity = await Opportunity.findById(id);

  if (!opportunity) {
    throw new ApiError(404, "Opportunity not found");
  }

  const isAdminUser = (req as any).user?.role === "admin";
  if (!isAdminUser && !isOpportunityPublishedRecord(opportunity)) {
    throw new ApiError(404, "Opportunity not found");
  }

  res
    .status(200)
    .json(
      new ApiResponse(200, opportunity, "Opportunity fetched successfully")
    );
});

const getOpportunityStats = asyncHandler(async (req, res) => {
  const now = new Date();
  const { isExpiredExpr, isLiveExpr, isPublishedActiveExpr } =
    buildStatsStatusExpressions(now);

  const [stats] = await Opportunity.aggregate([
    {
      $facet: {
        // 1. Overall Total Opportunities
        totalOpportunities: [
          {
            $count: "count",
          },
        ],

        // 2. Overall Live Opportunities (based on deadline, startDate, and status)
        totalLive: [
          {
            $match: {
              $expr: isLiveExpr,
            },
          },
          {
            $count: "count",
          },
        ],

        // 3. Overall Active/Published Opportunities
        totalActive: [
          {
            $match: {
              $expr: isPublishedActiveExpr,
            },
          },
          {
            $count: "count",
          },
        ],

        // 4. Overall Live and Published/Active Opportunities
        totalLiveAndActive: [
          {
            $match: {
              $expr: {
                $and: [isLiveExpr, isPublishedActiveExpr],
              },
            },
          },
          {
            $count: "count",
          },
        ],

        // 5. Overall Expired Opportunities (based on deadline or closed/expired status)
        totalExpired: [
          {
            $match: {
              $expr: isExpiredExpr,
            },
          },
          {
            $count: "count",
          },
        ],

        // 6. Breakdown by Category (Total, Live, Active, and Live&Active per category)
        categories: [
          {
            $match: {
              category: { $exists: true, $ne: null },
            },
          },
          {
            $group: {
              _id: "$category",
              total: { $sum: 1 },
              live: {
                $sum: {
                  $cond: [isLiveExpr, 1, 0],
                },
              },
              active: {
                $sum: {
                  $cond: [isPublishedActiveExpr, 1, 0],
                },
              },
              liveAndActive: {
                $sum: {
                  $cond: [
                    {
                      $and: [isLiveExpr, isPublishedActiveExpr],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
          {
            $project: {
              _id: 0,
              category: "$_id",
              total: 1,
              live: 1,
              active: 1,
              liveAndActive: 1,
            },
          },
          {
            $sort: {
              total: -1,
            },
          },
        ],
      },
    },
  ]);

  // Ensure every predefined category is present in the response (even if count is 0)
  const categoryMap = new Map(
    (stats?.categories || []).map((c: any) => [c.category, c])
  );

  const allCategories = OpportunityCategoryArray.map((cat: string) => {
    const found = categoryMap.get(cat) as any;
    return {
      category: cat,
      total: found?.total || 0,
      live: found?.live || 0,
      active: found?.active || 0,
      liveAndActive: found?.liveAndActive || 0,
    };
  });

  const responseData = {
    totalOpportunities: stats?.totalOpportunities?.[0]?.count || 0,
    totalLive: stats?.totalLive?.[0]?.count || 0,
    totalActive: stats?.totalActive?.[0]?.count || 0,
    totalLiveAndActive: stats?.totalLiveAndActive?.[0]?.count || 0,
    totalExpired: stats?.totalExpired?.[0]?.count || 0,
    categories: allCategories,
  };

  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        responseData,
        "Opportunity statistics and counts fetched successfully"
      )
    );
});

export {
  createOpportunity,
  editOpportunity,
  deleteOpportunity,
  searchAndFilterOpportunity,
  getOpportunitiesBystatus,
  getOpportunitiesById,
  getOpportunityStats,
};
