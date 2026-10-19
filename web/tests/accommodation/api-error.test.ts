import { describe, expect, test } from "bun:test";
import { ApiError, buildApiError } from "../../src/lib/api/client";
import { conflictFrom } from "../../src/lib/api/accommodation";

describe("ApiError — additive code/details (F1)", () => {
  test("message rules are unchanged: string error, zod flatten, status text fallback", () => {
    expect(buildApiError(400, "Bad Request", { error: "Select a property." }).message).toBe(
      "Select a property.",
    );
    expect(
      buildApiError(400, "Bad Request", {
        error: {
          formErrors: ["Form level"],
          fieldErrors: { name: ["Too short"], code: ["Required"] },
        },
      }).message,
    ).toBe("Form level, Too short, Required");
    expect(
      buildApiError(400, "Bad Request", { error: { formErrors: [], fieldErrors: {} } }).message,
    ).toBe("Bad Request");
    expect(buildApiError(500, "Internal Server Error", undefined).message).toBe(
      "Internal Server Error",
    );
    expect(buildApiError(502, "Bad Gateway", null).message).toBe("Bad Gateway");
    expect(buildApiError(404, "Not Found", "plain text").message).toBe("Not Found");
  });

  test("keeps status, the body as details, and the body's code", () => {
    const body = {
      error:
        "Cannot disable Short-Stay / Holiday Rental: 1 future commitment(s) at this property depend on it.",
      code: "MODEL_HAS_FUTURE_COMMITMENTS",
      propertyId: "p1",
      commitments: [{ kind: "HOLD", roomId: "r1", startDate: "2026-11-12", endDate: "2026-11-15" }],
    };
    const err = buildApiError(409, "Conflict", body);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toBeInstanceOf(Error);
    expect(err.status).toBe(409);
    expect(err.code).toBe("MODEL_HAS_FUTURE_COMMITMENTS");
    expect(err.details).toEqual(body);
  });

  test("no code when the body has none; the two-argument constructor still works", () => {
    expect(buildApiError(403, "Forbidden", { error: "Nope" }).code).toBeUndefined();
    const legacy = new ApiError(401, "Unauthorized");
    expect(legacy.status).toBe(401);
    expect(legacy.code).toBeUndefined();
    expect(legacy.details).toBeUndefined();
  });
});

describe("conflictFrom — 409 commitment lists", () => {
  test("reads `commitments` (models / buildings) and `conflicts` (unit not available)", () => {
    const models = conflictFrom(
      buildApiError(409, "Conflict", {
        error: "blocked",
        code: "MODEL_HAS_FUTURE_COMMITMENTS",
        commitments: [
          { kind: "RESERVATION_STAY", roomId: "r1", startDate: "2026-11-12", endDate: null },
        ],
      }),
    );
    expect(models).toEqual({
      message: "blocked",
      code: "MODEL_HAS_FUTURE_COMMITMENTS",
      commitments: [
        { kind: "RESERVATION_STAY", roomId: "r1", startDate: "2026-11-12", endDate: null },
      ],
    });
    const unit = conflictFrom(
      buildApiError(409, "Conflict", {
        error: "taken",
        conflicts: [{ kind: "HOLD", roomId: "r2", startDate: "2026-12-01", endDate: "2026-12-02" }],
      }),
    );
    expect(unit?.commitments).toHaveLength(1);
  });

  test("drops malformed entries; null for other statuses, plain 409s and non-API errors", () => {
    const mixed = conflictFrom(
      buildApiError(409, "Conflict", {
        error: "x",
        commitments: [
          null,
          { kind: 3 },
          { kind: "HOLD", roomId: "r", startDate: "2026-01-01", endDate: null },
        ],
      }),
    );
    expect(mixed?.commitments).toHaveLength(1);
    expect(
      conflictFrom(buildApiError(409, "Conflict", { error: "Code BLK-A is already used" })),
    ).toBeNull();
    expect(
      conflictFrom(buildApiError(400, "Bad Request", { error: "x", commitments: [] })),
    ).toBeNull();
    expect(conflictFrom(new Error("network"))).toBeNull();
  });
});
