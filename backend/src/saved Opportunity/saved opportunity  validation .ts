import { z } from "zod";

export const searchSavedOpportunitySchema = z.object({
  queryTerm: z.string().optional(),
  page: z.coerce.number().default(1).optional(),
  limit: z.coerce.number().default(10).optional(),
  organizationType: z
    .preprocess(
      (val) => {
        const list = Array.isArray(val) ? val : val ? [val] : undefined;
        if (!list) return undefined;
        return list.map((item) => {
          if (typeof item !== "string") return item;
          const lower = item.trim().toLowerCase();
          return lower === "international organisation"
            ? "international-organisation"
            : lower;
        });
      },
      z.array(
        z.enum([
          "government",
          "private",
          "university",
          "ngo",
          "start-up",
          "non-profit",
          "international-organisation",
        ])
      )
    )
    .optional(),

  category: z
    .enum([
      "Scholarship",
      "intership",
      "hackathon",
      "competition",
      "fellowship",
      "research",
      "open-source",
      "workshop",
    ])
    .optional(),
  sourceStatus: z.enum(["live", "expired"]).optional(),
});
