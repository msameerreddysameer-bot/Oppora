import { Resend } from "resend";
import { User } from "../user/user.model.ts";

export interface OpportunityNotificationInput {
  _id: string | { toString(): string };
  title: string;
  category?: string | undefined;
  organization?: string | undefined;
  description?: string | undefined;
  deadline?: Date | string | null | undefined;
  location?: string | undefined;
  benefitsSummary?: string | undefined;
  eligibilitySummary?: string | undefined;
  educationLevel?: string | undefined;
}

export interface EmailRecipient {
  email: string;
  FullName?: string | undefined;
}

export interface NotificationDispatchSummary {
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
}

const RESEND_BATCH_LIMIT = 100;
const BATCH_DELAY_MS = 600;
const DESCRIPTION_SNIPPET_MAX_LENGTH = 240;

const CATEGORY_LABEL_MAP: Record<string, string> = {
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

const EDUCATION_LEVEL_LABEL_MAP: Record<string, string> = {
  "high-school": "High School",
  diploma: "Diploma",
  undergraduate: "Undergraduate",
  postgraduate: "Postgraduate",
  phd: "PhD",
  all: "All Education Levels",
};

export function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.error("[Email Service Error]: RESEND_API_KEY is not configured.");
    return null;
  }
  return new Resend(apiKey);
}

export function getFrontendBaseUrl(): string {
  const rawFrontendUrl =
    process.env.FRONTEND_URL ||
    process.env.CORS_ORIGIN ||
    "https://oppora-iota.vercel.app";
  return rawFrontendUrl.trim().replace(/\/+$/, "");
}

export function getFromEmail(): string {
  return (
    process.env.RESEND_FROM_EMAIL?.trim() ||
    "Oppora Team <notifications@oppora.me>"
  );
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatOpportunityCategory(category?: string): string {
  const normalized = (category || "").trim().toLowerCase();
  if (!normalized) return "Opportunity";
  if (CATEGORY_LABEL_MAP[normalized]) {
    return CATEGORY_LABEL_MAP[normalized];
  }
  return normalized
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function formatEducationLevel(level?: string): string | null {
  const normalized = (level || "").trim().toLowerCase();
  if (!normalized) return null;
  return EDUCATION_LEVEL_LABEL_MAP[normalized] || normalized;
}

export function formatDeadlineDate(deadline?: Date | string | null): string {
  if (!deadline) return "Rolling / Check details";
  const parsedDate = deadline instanceof Date ? deadline : new Date(deadline);
  if (Number.isNaN(parsedDate.getTime())) {
    return typeof deadline === "string" && deadline.trim()
      ? deadline.trim()
      : "Rolling / Check details";
  }
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(parsedDate);
}

export function buildDescriptionSnippet(
  description?: string,
  maxLength = DESCRIPTION_SNIPPET_MAX_LENGTH
): string {
  const cleaned = (description || "").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return "Explore full details, eligibility criteria, benefits, and application steps directly on Oppora.";
  }
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  const sliced = cleaned.slice(0, maxLength);
  const lastSpaceIndex = sliced.lastIndexOf(" ");
  const boundary =
    lastSpaceIndex > Math.floor(maxLength * 0.6) ? lastSpaceIndex : maxLength;
  return `${sliced.slice(0, boundary).trimEnd()}...`;
}

export function buildOpportunityNotificationContent(
  opportunity: OpportunityNotificationInput,
  recipientName?: string
): { subject: string; html: string; text: string; opportunityUrl: string } {
  const frontendUrl = getFrontendBaseUrl();
  const opportunityId =
    typeof opportunity._id === "string"
      ? opportunity._id
      : opportunity._id.toString();
  const opportunityUrl = `${frontendUrl}/opportunities/${encodeURIComponent(opportunityId)}`;

  const categoryLabel = formatOpportunityCategory(opportunity.category);
  const titleText = opportunity.title.trim();
  const organizationText = (
    opportunity.organization || "Oppora Partner"
  ).trim();
  const deadlineText = formatDeadlineDate(opportunity.deadline);
  const locationText = (opportunity.location || "Remote / Online").trim();
  const educationText = formatEducationLevel(opportunity.educationLevel);
  const descriptionSnippet = buildDescriptionSnippet(opportunity.description);
  const benefitsText = (opportunity.benefitsSummary || "").trim();
  const eligibilityText = (opportunity.eligibilitySummary || "").trim();

  const firstName = (recipientName || "").trim().split(/\s+/)[0];
  const greetingText = firstName ? `Hi ${firstName},` : "Hi there,";

  const subject = `New ${categoryLabel}: ${titleText} (Last Date: ${deadlineText})`;

  const safeGreeting = escapeHtml(greetingText);
  const safeCategory = escapeHtml(categoryLabel);
  const safeTitle = escapeHtml(titleText);
  const safeOrg = escapeHtml(organizationText);
  const safeDeadline = escapeHtml(deadlineText);
  const safeLocation = escapeHtml(locationText);
  const safeDescription = escapeHtml(descriptionSnippet);
  const safeBenefits = benefitsText ? escapeHtml(benefitsText) : "";
  const safeEligibility = eligibilityText ? escapeHtml(eligibilityText) : "";
  const safeEducation = educationText ? escapeHtml(educationText) : "";
  const safeUrl = escapeHtml(opportunityUrl);

  const html = `
<div style="margin:0;padding:24px 12px;background-color:#f4f6fb;font-family:Arial,Helvetica,sans-serif;color:#1e293b;line-height:1.6;">
  <div style="max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <div style="background-color:#0f172a;padding:24px 28px;color:#ffffff;">
      <div style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#1d4ed8;color:#ffffff;font-size:12px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;">
        New ${safeCategory}
      </div>
      <h1 style="margin:14px 0 6px 0;font-size:22px;line-height:1.3;color:#ffffff;">
        ${safeTitle}
      </h1>
      <p style="margin:0;font-size:14px;color:#cbd5e1;">
        Hosted by <strong style="color:#ffffff;">${safeOrg}</strong>
      </p>
    </div>

    <div style="padding:26px 28px;">
      <p style="margin:0 0 14px 0;font-size:15px;color:#334155;">
        ${safeGreeting}
      </p>
      <p style="margin:0 0 18px 0;font-size:15px;color:#334155;">
        A new <strong>${safeCategory}</strong> has just been published on <strong>Oppora</strong> that you may want to apply for:
      </p>

      <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px 18px;margin-bottom:20px;">
        <p style="margin:0 0 8px 0;font-size:14px;color:#0f172a;">
          <strong>Application Deadline (Last Date):</strong>
          <span style="color:#b91c1c;font-weight:700;"> ${safeDeadline}</span>
        </p>
        <p style="margin:0 0 8px 0;font-size:14px;color:#334155;">
          <strong>Category:</strong> ${safeCategory} &nbsp;|&nbsp; <strong>Location:</strong> ${safeLocation}
        </p>
        ${
          safeEducation
            ? `<p style="margin:0 0 8px 0;font-size:14px;color:#334155;"><strong>Education Level:</strong> ${safeEducation}</p>`
            : ""
        }
        ${
          safeEligibility
            ? `<p style="margin:0 0 8px 0;font-size:14px;color:#334155;"><strong>Eligibility:</strong> ${safeEligibility}</p>`
            : ""
        }
        ${
          safeBenefits
            ? `<p style="margin:0;font-size:14px;color:#334155;"><strong>Highlights / Benefits:</strong> ${safeBenefits}</p>`
            : ""
        }
      </div>

      <h3 style="margin:0 0 8px 0;font-size:15px;color:#0f172a;">About this ${safeCategory}</h3>
      <p style="margin:0 0 24px 0;font-size:14px;color:#475569;line-height:1.65;">
        ${safeDescription}
      </p>

      <div style="margin:24px 0;text-align:center;">
        <a href="${safeUrl}"
           style="display:inline-block;background-color:#2563eb;color:#ffffff;padding:13px 26px;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;">
          View ${safeCategory} &amp; Apply
        </a>
      </div>

      <p style="margin:20px 0 6px 0;font-size:13px;color:#64748b;">
        If the button above doesn't work, open this link in your browser:
      </p>
      <p style="margin:0;font-size:13px;word-break:break-all;">
        <a href="${safeUrl}" style="color:#2563eb;">${safeUrl}</a>
      </p>

      <hr style="border:none;border-top:1px solid #e2e8f0;margin:26px 0 16px 0;" />
      <p style="margin:0;font-size:12px;color:#94a3b8;">
        You received this alert because your Oppora account email is verified. Sign in if prompted to view full details and track your application.
      </p>
    </div>
  </div>
</div>`.trim();

  const text = [
    `${greetingText}`,
    "",
    `New ${categoryLabel} Published on Oppora: ${titleText}`,
    `Organization: ${organizationText}`,
    `Application Deadline (Last Date): ${deadlineText}`,
    `Location: ${locationText}`,
    educationText ? `Education Level: ${educationText}` : "",
    eligibilityText ? `Eligibility: ${eligibilityText}` : "",
    benefitsText ? `Benefits: ${benefitsText}` : "",
    "",
    `Summary: ${descriptionSnippet}`,
    "",
    `View full details and apply: ${opportunityUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return { subject, html, text, opportunityUrl };
}

function deduplicateRecipients(recipients: EmailRecipient[]): EmailRecipient[] {
  const uniqueByEmail = new Map<string, EmailRecipient>();
  for (const recipient of recipients) {
    const email = (recipient.email || "").trim();
    if (!email || !email.includes("@")) continue;
    const key = email.toLowerCase();
    if (!uniqueByEmail.has(key)) {
      uniqueByEmail.set(key, {
        email,
        FullName: recipient.FullName,
      });
    }
  }
  return Array.from(uniqueByEmail.values());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Dispatches an opportunity alert email to all verified student users via Resend Batch API.
 * Designed to fail safely without crashing callers if Resend returns errors.
 */
export async function sendOpportunityPublishedEmails(
  opportunity: OpportunityNotificationInput,
  options?: {
    resendClient?: Resend;
    recipients?: EmailRecipient[];
    batchDelayMs?: number;
  }
): Promise<NotificationDispatchSummary> {
  const resend = options?.resendClient ?? getResendClient();
  if (!resend) {
    return { totalRecipients: 0, sentCount: 0, failedCount: 0 };
  }

  let rawRecipients: EmailRecipient[];
  if (options?.recipients) {
    rawRecipients = options.recipients;
  } else {
    const verifiedUsers = await User.find({
      role: "user",
      isEmailVerified: true,
    })
      .select("email FullName")
      .lean();

    rawRecipients = verifiedUsers.map((u) => ({
      email: u.email,
      FullName: u.FullName,
    }));
  }

  const recipients = deduplicateRecipients(rawRecipients);
  if (recipients.length === 0) {
    return { totalRecipients: 0, sentCount: 0, failedCount: 0 };
  }

  const fromEmail = getFromEmail();
  const delayMs = options?.batchDelayMs ?? BATCH_DELAY_MS;
  let sentCount = 0;
  let failedCount = 0;

  for (let i = 0; i < recipients.length; i += RESEND_BATCH_LIMIT) {
    const chunk = recipients.slice(i, i + RESEND_BATCH_LIMIT);
    const batchPayload = chunk.map((recipient) => {
      const { subject, html, text } = buildOpportunityNotificationContent(
        opportunity,
        recipient.FullName
      );
      return {
        from: fromEmail,
        to: recipient.email,
        subject,
        html,
        text,
      };
    });

    try {
      const response = await resend.batch.send(batchPayload, {
        batchValidation: "permissive",
      });

      if (response.error) {
        failedCount += chunk.length;
        console.error(
          "[Opportunity Email Notification Error]: Resend rejected batch:",
          response.error.message
        );
      } else {
        const chunkErrors = Array.isArray(response.data?.errors)
          ? response.data.errors.length
          : 0;
        const chunkSent = Array.isArray(response.data?.data)
          ? response.data.data.length
          : Math.max(0, chunk.length - chunkErrors);
        sentCount += chunkSent;
        failedCount += chunkErrors;

        if (chunkErrors > 0) {
          console.warn(
            `[Opportunity Email Notification Warning]: ${chunkErrors} email(s) failed in batch.`
          );
        }
      }
    } catch (err: any) {
      failedCount += chunk.length;
      console.error(
        "[Opportunity Email Notification Failed]:",
        err?.message || "Could not dispatch batch emails via Resend"
      );
    }

    if (i + RESEND_BATCH_LIMIT < recipients.length && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  console.info(
    `[Opportunity Email Notification]: Dispatched "${opportunity.title}" (${formatOpportunityCategory(opportunity.category)}) -> sent: ${sentCount}, failed: ${failedCount}, total: ${recipients.length}`
  );

  return {
    totalRecipients: recipients.length,
    sentCount,
    failedCount,
  };
}
