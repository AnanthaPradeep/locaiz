import { describe, expect, it } from "vitest";
import { briefDifferences, briefFromForm, type Brief } from "./project-brief";

const current: Brief = {
  title: "Basket order", specifications: "40 cm diameter\nSample quantity: 2", quantity: 100, unit: "units",
  destination: "Chennai", deadline: "2026-12-20", currency: "INR", custom: true,
};

describe("shared project brief comparisons", () => {
  it("preserves unchanged sample quantities and highlights revised free text and required date", () => {
    const proposed = { ...current, specifications: "Sample quantity: 2\n45 cm diameter", deadline: "2026-12-22" };
    expect(briefDifferences(current, proposed).filter(({ status }) => status !== "Unchanged").map(({ label }) => label))
      .toEqual(["Specifications", "Required date"]);
    expect(briefDifferences(current, { ...current, deadline: null }).find(({ label }) => label === "Required date")?.status).toBe("Removed");
  });

  it("normalizes one sample line and rejects invalid sample quantities", () => {
    const form = new FormData();
    for (const [key, value] of Object.entries(current)) form.set(key, String(value));
    form.set("sample", "3");
    expect(briefFromForm(form).specifications).toBe("Sample quantity: 3\n40 cm diameter");
    form.set("sample", "2.5");
    expect(() => briefFromForm(form)).toThrow(/whole sample quantity/);
  });
});
