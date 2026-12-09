import test from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";

process.env.ACCESS_TOKEN_SECRET ||= "test_access_secret_minimum_10_chars";
process.env.ACCESS_TOKEN_EXPIRY ||= "1h";
process.env.REFRESH_TOKEN_SECRET ||= "test_refresh_secret_minimum_10_chars";
process.env.REFRESH_TOKEN__EXPIRY ||= "2d";
process.env.PASSWORD_PEPPER ||= "test_pepper_123";
process.env.CLOUDINARY_URL ||= "cloudinary://key:secret@demo";
process.env.CLOUDINARY_API_KEY ||= "key";
process.env.CLOUDINARY_API_SECRET ||= "secret";
process.env.CLOUDINARY_CLOUD_NAME ||= "demo";
process.env.RESEND_API_KEY ||= "re_test_key";
process.env.RESEND_FROM_EMAIL ||= "Oppora <notifications@oppora.me>";
process.env.FRONTEND_URL ||= "https://oppora-iota.vercel.app";

const {
  buildPublishedOnlyMatch,
  buildDraftOnlyMatch,
  buildSourceStatusMatch,
  isOpportunityPublishedRecord,
} = await import("../opportunity/opportunityStatus.ts");
const { createOpportunitySchema, searchOpportunitySchema } =
  await import("../opportunity/opportunity.validation.ts");
const { searchSavedOpportunitySchema } =
  await import("../saved Opportunity/saved opportunity  validation .ts");
const { getUserApplicationsAndsearchAndfiltersSchema } =
  await import("../application/application validation.ts");
const { createOpportunity, getOpportunitiesById, searchAndFilterOpportunity } =
  await import("../opportunity/opportunity.controller.ts");
const { updateUserProfileDetails } = await import("../user/user.controller.ts");
const { Opportunity } = await import("../opportunity/opportunity.model.ts");
const { User } = await import("../user/user.model.ts");
const frontendStatus =
  await import("../../../frontend/src/lib/opportunityStatus.ts");

function createMockRes() {
  const state: { statusCode: number; body: any } = {
    statusCode: 0,
    body: null,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: any) {
      state.body = payload;
      return res;
    },
  };
  return { res: res as any, state };
}

function runController(handler: any, req: any, res: any): Promise<void> {
  return new Promise((resolve, reject) => {
    const origJson = res.json.bind(res);
    res.json = (payload: any) => {
      const result = origJson(payload);
      resolve();
      return result;
    };

    try {
      handler(req, res, (err: any) => {
        if (err) reject(err);
        else resolve();
      });
    } catch (err) {
      reject(err);
    }
  });
}

test("opportunityStatus helpers build date-based live/expired queries and draft visibility guards", () => {
  const now = new Date("2026-12-06T06:00:00.000Z");

  const expiredMatch = buildSourceStatusMatch("expired", now);
  assert.ok(Array.isArray(expiredMatch.$or));
  assert.deepEqual(expiredMatch.$or[2], { deadline: { $lt: now } });

  const liveMatch = buildSourceStatusMatch("live", now, "opportunityDetails.");
  assert.ok(Array.isArray(liveMatch.$and));
  assert.deepEqual(liveMatch.$and[0], {
    "opportunityDetails.sourceStatus": { $ne: "expired" },
  });
  assert.deepEqual(liveMatch.$and[2], {
    $or: [
      { "opportunityDetails.deadline": { $gte: now } },
      { "opportunityDetails.deadline": null },
      { "opportunityDetails.deadline": { $exists: false } },
    ],
  });
  assert.deepEqual(liveMatch.$and[3], {
    $or: [
      { "opportunityDetails.startDate": { $lte: now } },
      { "opportunityDetails.startDate": null },
      { "opportunityDetails.startDate": { $exists: false } },
    ],
  });

  assert.equal(
    isOpportunityPublishedRecord({
      publicationStatus: "draft",
      status: "active",
    }),
    false
  );
  assert.equal(
    isOpportunityPublishedRecord({
      publicationStatus: "published",
      status: "draft",
    }),
    true
  );
  assert.equal(isOpportunityPublishedRecord({ status: "active" }), true);
  assert.ok(Array.isArray(buildPublishedOnlyMatch().$or));
  assert.ok(Array.isArray(buildDraftOnlyMatch().$or));
});

test("validation schemas normalize org types, categories, and JSON/single arrays cleanly", () => {
  const searchParsed = searchOpportunitySchema.safeParse({
    organizationType: ["nGO", "non-Profit", "international organisation"],
    publicationStatus: "published",
    status: "active",
  });
  assert.equal(searchParsed.success, true);
  if (searchParsed.success) {
    assert.deepEqual(searchParsed.data.organizationType, [
      "ngo",
      "non-profit",
      "international-organisation",
    ]);
    assert.equal(searchParsed.data.publicationStatus, "published");
    assert.equal(searchParsed.data.status, "active");
  }

  const savedParsed = searchSavedOpportunitySchema.safeParse({
    organizationType: "international-organisation",
    sourceStatus: "expired",
  });
  assert.equal(savedParsed.success, true);

  const appParsed = getUserApplicationsAndsearchAndfiltersSchema.safeParse({
    category: "scholarship",
  });
  assert.equal(appParsed.success, true);
  if (appParsed.success) {
    assert.equal(appParsed.data.category, "Scholarship");
  }

  const createParsed = createOpportunitySchema.safeParse({
    category: "Scholarship",
    title: "Merit Grant",
    description: "Desc",
    organization: "Org",
    organizationType: "ngo",
    requiredDocuments: JSON.stringify(["Transcript"]),
    startDate: "2026-12-01",
    deadline: "2026-12-20",
    officialSourceUrl: "https://example.com",
    eligibility: JSON.stringify(["Undergraduates"]),
    eligibilitySummary: "UG",
    benefitsSummary: "$1000",
    location: "Remote",
    sourceStatus: "live",
    educationLevel: "undergraduate",
    applicationUrl: "https://example.com/apply",
    benefits: "Single Benefit",
    gender: "all",
  });
  assert.equal(createParsed.success, true);
  if (createParsed.success) {
    assert.deepEqual(createParsed.data.requiredDocuments, ["Transcript"]);
    assert.deepEqual(createParsed.data.eligibility, ["Undergraduates"]);
    assert.deepEqual(createParsed.data.benefits, ["Single Benefit"]);
  }
});

test("searchAndFilterOpportunity enforces published-only for students and handles both $search and filter-only $match", async () => {
  const originalAggregate = Opportunity.aggregate;
  let capturedPipeline: any[] = [];

  try {
    (Opportunity as any).aggregate = async (pipeline: any[]) => {
      capturedPipeline = pipeline;
      return [{ totalCount: [{ count: 0 }], paginatedResults: [] }];
    };

    const studentMock = createMockRes();
    await runController(
      searchAndFilterOpportunity,
      {
        query: {
          queryTerm: "scholarship",
          sourceStatus: "live",
          publicationStatus: "draft", // Student tries requesting drafts -> must be ignored!
        },
        user: { _id: new Types.ObjectId(), role: "user" },
      },
      studentMock.res
    );

    assert.equal(studentMock.state.statusCode, 200);
    // $search should NOT contain stale sourceStatus phrase filter
    assert.equal(capturedPipeline[0]?.$search?.compound?.filter, undefined);
    // Stage 1 must be post-$search $match enforcing published + date-based live
    const matchStage = capturedPipeline[1]?.$match;
    assert.ok(matchStage);
    assert.ok(Array.isArray(matchStage.$and));
    assert.equal(matchStage.$and.length, 2);

    // Admin filtering by dropdown without queryTerm uses direct $match without $search
    const adminMock = createMockRes();
    await runController(
      searchAndFilterOpportunity,
      {
        query: { publicationStatus: "draft", sourceStatus: "expired" },
        user: { _id: new Types.ObjectId(), role: "admin" },
      },
      adminMock.res
    );
    assert.equal(adminMock.state.statusCode, 200);
    assert.equal(capturedPipeline[0]?.$search, undefined);
    const adminMatch = capturedPipeline[0]?.$match;
    assert.ok(adminMatch?.$and);
    assert.equal(adminMatch.$and.length, 2);
  } finally {
    (Opportunity as any).aggregate = originalAggregate;
  }
});

test("getOpportunitiesById blocks drafts for students and allows admins", async () => {
  const originalFindById = Opportunity.findById;
  const oppId = new Types.ObjectId().toString();

  try {
    (Opportunity as any).findById = async () => ({
      _id: oppId,
      title: "Draft Listing",
      status: "draft",
      publicationStatus: "draft",
    });

    const studentMock = createMockRes();
    await assert.rejects(
      runController(
        getOpportunitiesById,
        { params: { id: oppId }, user: { role: "user" } },
        studentMock.res
      ),
      (err: any) => err.statusCode === 404
    );

    const adminMock = createMockRes();
    await runController(
      getOpportunitiesById,
      { params: { id: oppId }, user: { role: "admin" } },
      adminMock.res
    );
    assert.equal(adminMock.state.statusCode, 200);
  } finally {
    (Opportunity as any).findById = originalFindById;
  }
});

test("createOpportunity allows draft without logo and rejects deadline earlier than startDate", async () => {
  const originalCreate = Opportunity.create;
  const createdDocs: any[] = [];

  try {
    (Opportunity as any).create = async (doc: any) => {
      createdDocs.push(doc);
      return { _id: new Types.ObjectId(), ...doc };
    };

    const basePayload = {
      category: "hackathon",
      title: "Draft Hack",
      description: "Desc",
      organization: "Org",
      organizationType: "private",
      requiredDocuments: [],
      startDate: "2026-12-10",
      deadline: "2026-12-20",
      officialSourceUrl: "https://example.com",
      eligibility: ["All"],
      eligibilitySummary: "All",
      benefitsSummary: "Prizes",
      location: "Remote",
      sourceStatus: "live",
      educationLevel: "undergraduate",
      applicationUrl: "https://example.com/apply",
      benefits: ["Prizes"],
      gender: "all",
    };

    // Draft without file succeeds
    const draftMock = createMockRes();
    await runController(
      createOpportunity,
      {
        body: { ...basePayload, publicationStatus: "draft", status: "draft" },
        user: { _id: new Types.ObjectId() },
      },
      draftMock.res
    );
    assert.equal(draftMock.state.statusCode, 201);
    assert.equal(createdDocs[0]?.organizationLogo, "");

    // Backwards dates fail with 400
    const badDatesMock = createMockRes();
    await assert.rejects(
      runController(
        createOpportunity,
        {
          body: {
            ...basePayload,
            startDate: "2026-12-25",
            deadline: "2026-12-10",
            publicationStatus: "draft",
          },
          user: { _id: new Types.ObjectId() },
        },
        badDatesMock.res
      ),
      (err: any) => err.statusCode === 400
    );
  } finally {
    (Opportunity as any).create = originalCreate;
  }
});

test("updateUserProfileDetails supports removeAvatar and clearing college/branch", async () => {
  const originalFindByIdAndUpdate = User.findByIdAndUpdate;
  let capturedSet: any = null;

  try {
    (User as any).findByIdAndUpdate = (_id: any, update: any) => {
      capturedSet = update.$set;
      return {
        select: async () => ({ _id: "1", ...capturedSet }),
      };
    };

    const resMock = createMockRes();
    await runController(
      updateUserProfileDetails,
      {
        user: { _id: new Types.ObjectId() },
        body: {
          college: "",
          branch: "",
          year: "",
          removeAvatar: "true",
        },
      },
      resMock.res
    );

    assert.equal(resMock.state.statusCode, 200);
    assert.equal(capturedSet.avatar, "");
    assert.equal(capturedSet.college, "");
    assert.equal(capturedSet.branch, "");
    assert.equal(capturedSet.year, "");
  } finally {
    (User as any).findByIdAndUpdate = originalFindByIdAndUpdate;
  }
});

test("frontend getOpportunityDisplayStatus computes Expired, Upcoming, Closing soon, and Open accurately", () => {
  const now = new Date("2026-12-06T12:00:00.000Z").getTime();

  // Expired deadline overrides stale sourceStatus: "live"
  const expired = frontendStatus.getOpportunityDisplayStatus(
    {
      sourceStatus: "live",
      status: "active",
      startDate: "2026-11-01T00:00:00.000Z",
      deadline: "2026-12-01T00:00:00.000Z",
    },
    now
  );
  assert.equal(expired.state, "expired");
  assert.equal(expired.label, "Expired");
  assert.equal(expired.isExpired, true);
  assert.equal(expired.isLive, false);

  // Future startDate -> Upcoming
  const upcoming = frontendStatus.getOpportunityDisplayStatus(
    {
      sourceStatus: "live",
      status: "active",
      startDate: "2026-12-15T00:00:00.000Z",
      deadline: "2027-01-15T00:00:00.000Z",
    },
    now
  );
  assert.equal(upcoming.state, "upcoming");
  assert.equal(upcoming.label, "Upcoming");
  assert.equal(upcoming.isUpcoming, true);
  assert.equal(upcoming.isLive, false);

  // Within 7 days -> Closing soon (live)
  const closingSoon = frontendStatus.getOpportunityDisplayStatus(
    {
      sourceStatus: "live",
      status: "active",
      startDate: "2026-12-01T00:00:00.000Z",
      deadline: "2026-12-10T00:00:00.000Z",
    },
    now
  );
  assert.equal(closingSoon.state, "closing-soon");
  assert.equal(closingSoon.label, "Closing soon");
  assert.equal(closingSoon.isLive, true);

  // > 7 days left -> Open (live)
  const open = frontendStatus.getOpportunityDisplayStatus(
    {
      sourceStatus: "live",
      status: "active",
      startDate: "2026-12-01T00:00:00.000Z",
      deadline: "2026-12-25T00:00:00.000Z",
    },
    now
  );
  assert.equal(open.state, "live");
  assert.equal(open.label, "Open");
  assert.equal(open.isLive, true);

  assert.equal(frontendStatus.formatCategoryLabel("intership"), "Internship");
  assert.equal(frontendStatus.formatCategoryLabel("internship"), "Internship");
  assert.equal(
    frontendStatus.formatOrganizationTypeLabel("international-organisation"),
    "International Organisation"
  );
});
