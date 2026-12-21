import { describe, it, expect } from "vitest";
import {
  BULK_ACTION_MAX_USERS,
  bulkUserIdsSchema,
} from "./bulk-user-ids-schema";

describe("bulkUserIdsSchema", () => {
  it("removes duplicate ids, keeping first-seen order", () => {
    expect(bulkUserIdsSchema.parse(["b", "a", "b", "a", "c"])).toEqual([
      "b",
      "a",
      "c",
    ]);
  });

  it("rejects an empty selection", () => {
    const result = bulkUserIdsSchema.safeParse([]);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      "Select at least one volunteer"
    );
  });

  it("rejects empty-string ids", () => {
    expect(bulkUserIdsSchema.safeParse(["u1", ""]).success).toBe(false);
  });

  it("accepts a full page and rejects anything larger", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);
    expect(bulkUserIdsSchema.safeParse(ids(BULK_ACTION_MAX_USERS)).success).toBe(
      true
    );
    const tooMany = bulkUserIdsSchema.safeParse(ids(BULK_ACTION_MAX_USERS + 1));
    expect(tooMany.success).toBe(false);
    expect(tooMany.error?.issues[0]?.message).toBe(
      `Select at most ${BULK_ACTION_MAX_USERS} volunteers at a time`
    );
  });
});
