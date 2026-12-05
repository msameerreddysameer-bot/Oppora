import test from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";

// Populate required env vars before importing modules that parse envSchema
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
process.env.FRONTEND_URL ||= "https://oppora.me";

const emailService = await import("../utils/email.service.ts");
const { User } = await import("../user/user.model.ts");
const { Opportunity } = await import("../opportunity/opportunity.model.ts");
const { createOpportunitySchema } =
  await import("../opportunity/opportunity.validation.ts");
const { createOpportunity, editOpportunity } =
  await import("../opportunity/opportunity.controller.ts");
const { v2: cloudinary } = await import("cloudinary");
const fs = await import("node:fs");
const path = await import("node:path");
const os = await import("node:os");
const authRedirect = await import("../../../frontend/src/lib/authRedirect.ts");

test("formatOpportunityCategory maps schema enums and typos cleanly", () => {
  assert.equal(
    emailService.formatOpportunityCategory("Scholarship"),
    "Scholarship"
  );
  assert.equal(
    emailService.formatOpportunityCategory("intership"),
    "Internship"
  );
  assert.equal(
    emailService.formatOpportunityCategory("hackathon"),
    "Hackathon"
  );
  assert.equal(
    emailService.formatOpportunityCategory("open-source"),
    "Open Source"
  );
});

test("buildOpportunityNotificationContent builds safe, dynamic HTML and text with deadline and link", () => {
  const result = emailService.buildOpportunityNotificationContent(
    {
      _id: "67a000000000000000000123",
      title: 'Google <Summer> "Scholarship"',
      category: "Scholarship",
      organization: "Google India",
      description:
        "A comprehensive fellowship & scholarship program supporting underrepresented computer science students across India with mentorship and financial aid.",
      deadline: new Date("2026-12-25T10:00:00.000Z"),
      location: "Remote",
      benefitsSummary: "INR 1,00,000 stipend",
    },
    "Sameer Reddy"
  );

  assert.equal(
    result.opportunityUrl,
    "https://oppora.me/opportunities/67a000000000000000000123"
  );
  assert.ok(result.subject.includes("New Scholarship:"));
  assert.ok(result.subject.includes("25 Dec 2026"));
  assert.ok(result.html.includes("Hi Sameer,"));
  assert.ok(
    result.html.includes("Google &lt;Summer&gt; &quot;Scholarship&quot;")
  );
  assert.ok(!result.html.includes("<Summer>"));
  assert.ok(result.html.includes("Application Deadline (Last Date):"));
  assert.ok(result.html.includes("25 Dec 2026"));
  assert.ok(
    result.html.includes(
      "https://oppora.me/opportunities/67a000000000000000000123"
    )
  );
  assert.ok(result.text.includes("Last Date): 25 Dec 2026"));
});

test("sendOpportunityPublishedEmails queries only verified student users, deduplicates, and batches in chunks of 100", async () => {
  const capturedBatches: any[][] = [];
  let queriedFilter: any = null;

  const originalFind = User.find;
  try {
    (User as any).find = (filter: any) => {
      queriedFilter = filter;
      const users = [
        ...Array.from({ length: 105 }, (_, idx) => ({
          email: `student${idx}@example.com`,
          FullName: `Student ${idx}`,
        })),
        { email: "STUDENT0@example.com", FullName: "Duplicate User" },
      ];
      return {
        select: () => ({
          lean: async () => users,
        }),
      };
    };

    const mockResend = {
      batch: {
        send: async (payload: any[]) => {
          capturedBatches.push(payload);
          return {
            data: {
              data: payload.map((_, i) => ({ id: `email_${i}` })),
              errors: [],
            },
            error: null,
          };
        },
      },
    } as any;

    const summary = await emailService.sendOpportunityPublishedEmails(
      {
        _id: "67a000000000000000000999",
        title: "HackMIT 2026",
        category: "hackathon",
        organization: "MIT",
        description: "Build real-world projects in 36 hours.",
        deadline: "2026-11-30T00:00:00.000Z",
      },
      { resendClient: mockResend, batchDelayMs: 0 }
    );

    assert.deepEqual(queriedFilter, { role: "user", isEmailVerified: true });
    assert.equal(summary.totalRecipients, 105);
    assert.equal(summary.sentCount, 105);
    assert.equal(summary.failedCount, 0);
    assert.equal(capturedBatches.length, 2);
    assert.equal(capturedBatches[0]?.length, 100);
    assert.equal(capturedBatches[1]?.length, 5);
    assert.equal(capturedBatches[0]?.[0]?.to, "student0@example.com");
  } finally {
    (User as any).find = originalFind;
  }
});

test("createOpportunitySchema accepts status and publicationStatus", () => {
  const validDraft = createOpportunitySchema.safeParse({
    category: "hackathon",
    title: "Global Hackathon",
    description: "Build AI solutions",
    organization: "Oppora",
    organizationType: "start-up",
    requiredDocuments: [],
    startDate: "2026-11-01",
    deadline: "2026-12-01",
    officialSourceUrl: "https://oppora.me",
    eligibility: ["All students"],
    eligibilitySummary: "Open to undergraduates",
    benefitsSummary: "$5,000 prize pool",
    location: "Remote",
    sourceStatus: "live",
    educationLevel: "undergraduate",
    applicationUrl: "https://oppora.me/apply",
    benefits: ["Prize money"],
    gender: "all",
    status: "active",
    publicationStatus: "published",
  });

  assert.equal(validDraft.success, true);
  if (validDraft.success) {
    assert.equal(validDraft.data.publicationStatus, "published");
    assert.equal(validDraft.data.status, "active");
  }
});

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
    Promise.resolve(
      handler(req, res, (err: any) => {
        if (err) reject(err);
        else resolve();
      })
    )
      .then(() => resolve())
      .catch(reject);
  });
}

test("createOpportunity sends emails ONLY when published, not when draft", async () => {
  const tempLogoPath = path.join(os.tmpdir(), `oppora-test-${Date.now()}.png`);
  fs.writeFileSync(tempLogoPath, "fake-image-bytes");

  const originalUploader = cloudinary.uploader.upload;
  const originalCreate = Opportunity.create;
  const originalUserFind = User.find;
  const originalFetch = globalThis.fetch;
  const sentEmails: any[] = [];

  try {
    (cloudinary.uploader as any).upload = async () => ({
      secure_url: "https://cdn.example.com/logo.png",
    });

    (User as any).find = () => ({
      select: () => ({
        lean: async () => [
          { email: "alice@example.com", FullName: "Alice" },
          { email: "bob@example.com", FullName: "Bob" },
        ],
      }),
    });

    const createdPayloads: any[] = [];
    (Opportunity as any).create = async (doc: any) => {
      createdPayloads.push(doc);
      return {
        _id: new Types.ObjectId(),
        ...doc,
      };
    };

    globalThis.fetch = (async (_url: any, init?: any) => {
      const batch = JSON.parse(String(init?.body || "[]"));
      sentEmails.push(...batch);
      return new Response(
        JSON.stringify({
          data: batch.map((_: any, idx: number) => ({ id: `id_${idx}` })),
          errors: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;

    const baseBody = {
      category: "Scholarship",
      title: "National Merit Scholarship",
      description: "Full tuition support for engineering students.",
      organization: "Ministry of Education",
      organizationType: "government",
      requiredDocuments: ["ID Card"],
      startDate: "2026-11-01",
      deadline: "2026-12-20",
      officialSourceUrl: "https://example.gov",
      eligibility: ["UG students"],
      eligibilitySummary: "Enrolled UG students",
      benefitsSummary: "Full tuition fee waiver",
      location: "India",
      sourceStatus: "live",
      educationLevel: "undergraduate",
      applicationUrl: "https://example.gov/apply",
      benefits: ["Tuition waiver"],
      gender: "all",
    };

    // 1. Draft creation -> must NOT send email
    fs.writeFileSync(tempLogoPath, "fake-image-bytes");
    const draftMock = createMockRes();
    await runController(
      createOpportunity,
      {
        body: { ...baseBody, status: "draft", publicationStatus: "draft" },
        file: { path: tempLogoPath },
        user: { _id: new Types.ObjectId() },
      },
      draftMock.res
    );
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(draftMock.state.statusCode, 201);
    assert.equal(createdPayloads[0]?.publicationStatus, "draft");
    assert.equal(sentEmails.length, 0);

    // 2. Published creation -> MUST send email to ALL verified users
    fs.writeFileSync(tempLogoPath, "fake-image-bytes");
    const pubMock = createMockRes();
    await runController(
      createOpportunity,
      {
        body: { ...baseBody, status: "active", publicationStatus: "published" },
        file: { path: tempLogoPath },
        user: { _id: new Types.ObjectId() },
      },
      pubMock.res
    );
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(pubMock.state.statusCode, 201);
    assert.equal(createdPayloads[1]?.publicationStatus, "published");
    assert.ok(createdPayloads[1]?.notificationSentAt instanceof Date);
    assert.equal(sentEmails.length, 2);
    assert.deepEqual(
      sentEmails.map((e) => e.to),
      ["alice@example.com", "bob@example.com"]
    );
  } finally {
    if (fs.existsSync(tempLogoPath)) fs.unlinkSync(tempLogoPath);
    (cloudinary.uploader as any).upload = originalUploader;
    (Opportunity as any).create = originalCreate;
    (User as any).find = originalUserFind;
    globalThis.fetch = originalFetch;
  }
});

test("editOpportunity sends email ONLY on draft->published transition, NOT when editing already-published opportunities", async () => {
  const oppId = new Types.ObjectId().toString();
  const originalFindById = Opportunity.findById;
  const originalFindOneAndUpdate = Opportunity.findOneAndUpdate;
  const originalFindByIdAndUpdate = Opportunity.findByIdAndUpdate;
  const originalUserFind = User.find;
  const originalFetch = globalThis.fetch;

  const sentEmails: any[] = [];
  let currentOpp: any = {
    _id: oppId,
    title: "AI Research Grant",
    category: "research",
    organization: "DeepLab",
    description: "Research funding for undergrads.",
    deadline: new Date("2026-12-15"),
    status: "draft",
    publicationStatus: "draft",
    notificationSentAt: null,
  };

  try {
    (User as any).find = () => ({
      select: () => ({
        lean: async () => [
          { email: "student@example.com", FullName: "Student" },
        ],
      }),
    });

    globalThis.fetch = (async (_url: any, init?: any) => {
      const batch = JSON.parse(String(init?.body || "[]"));
      sentEmails.push(...batch);
      return new Response(
        JSON.stringify({
          data: batch.map((_: any, idx: number) => ({ id: `id_${idx}` })),
          errors: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;

    (Opportunity as any).findById = async () => currentOpp;
    (Opportunity as any).findOneAndUpdate = async (
      _filter: any,
      update: any
    ) => {
      if (currentOpp.notificationSentAt) return null;
      currentOpp = { ...currentOpp, ...update.$set };
      return currentOpp;
    };
    (Opportunity as any).findByIdAndUpdate = async (
      _id: string,
      update: any
    ) => {
      currentOpp = { ...currentOpp, ...update.$set };
      return currentOpp;
    };

    // 1. Publishing draft for the first time -> sends email
    const firstPublish = createMockRes();
    await runController(
      editOpportunity,
      {
        params: { id: oppId },
        body: { status: "active", publicationStatus: "published" },
      },
      firstPublish.res
    );
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(firstPublish.state.statusCode, 200);
    assert.equal(sentEmails.length, 1);

    // 2. Editing an already-published opportunity -> must NOT send email
    const editPublished = createMockRes();
    await runController(
      editOpportunity,
      {
        params: { id: oppId },
        body: {
          title: "AI Research Grant (Updated Deadline)",
          status: "active",
          publicationStatus: "published",
        },
      },
      editPublished.res
    );
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(editPublished.state.statusCode, 200);
    assert.equal(sentEmails.length, 1);
  } finally {
    (Opportunity as any).findById = originalFindById;
    (Opportunity as any).findOneAndUpdate = originalFindOneAndUpdate;
    (Opportunity as any).findByIdAndUpdate = originalFindByIdAndUpdate;
    (User as any).find = originalUserFind;
    globalThis.fetch = originalFetch;
  }
});

test("authRedirect helpers preserve deep links safely and reject open redirects", () => {
  assert.equal(
    authRedirect.buildLoginUrlWithRedirect("/opportunities/123", "", ""),
    "/login?redirect=%2Fopportunities%2F123"
  );
  assert.equal(
    authRedirect.buildLoginUrlWithRedirect("/login", "", ""),
    "/login"
  );
  assert.equal(
    authRedirect.getSafeRedirectPath(
      "?redirect=%2Fopportunities%2F123",
      null,
      false
    ),
    "/opportunities/123"
  );
  // Prevent admin redirect to student link and student redirect to admin link
  assert.equal(
    authRedirect.getSafeRedirectPath(
      "?redirect=%2Fopportunities%2F123",
      null,
      true
    ),
    null
  );
  assert.equal(
    authRedirect.getSafeRedirectPath("?redirect=%2Fadmin%2Fusers", null, false),
    null
  );
  // Prevent open redirects
  assert.equal(
    authRedirect.getSafeRedirectPath(
      "?redirect=https%3A%2F%2Fevil.com",
      null,
      false
    ),
    null
  );
  assert.equal(
    authRedirect.getSafeRedirectPath("?redirect=%2F%2Fevil.com", null, false),
    null
  );
});
