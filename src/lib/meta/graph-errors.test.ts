import { describe, expect, it } from "vitest";
import { isCredentialFailure } from "./graph-errors";

describe("isCredentialFailure", () => {
  it.each([{ status: 401 }, { status: 403 }, { graphCode: 190 }, { graphCode: 10 }, { graphCode: 200 }, { status: 400, graphCode: 190 }])(
    "%o es falla de credencial",
    (r) => expect(isCredentialFailure(r)).toBe(true),
  );
  it.each([{ status: 400, graphCode: 131047 }, { status: 400, graphCode: 131026 }, { status: 500 }, { status: 503, graphCode: 2 }, {}])(
    "%o no es falla de credencial",
    (r) => expect(isCredentialFailure(r)).toBe(false),
  );
});
