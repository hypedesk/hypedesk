// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mountWidget } from "./harness.ts";

const goal = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Goal ${id}`,
  metric: "follows",
  platforms: [],
  target: 1000,
  current: 250,
  active: true,
  ...over,
});
const session = (goals: unknown[]) => ({ totals: {}, top: {}, viewers: {}, goals });
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-goal-id]")];

describe("goals widget", () => {
  it("renders the active goals with progress", () => {
    const w = mountWidget("goals", { lang: "en" });
    w.load({ session: session([goal("a"), goal("b", { active: false })]) });
    expect(rows().map((r) => r.dataset.goalId)).toEqual(["a"]);
    const row = rows()[0] as HTMLElement;
    expect(row.textContent).toContain("Goal a");
    expect(row.textContent).toContain("250 / 1,000");
    expect(row.querySelector<HTMLElement>(".fill")?.style.width).toBe("25%");
    expect(row.hasAttribute("data-complete")).toBe(false);
  });

  it("marks complete goals and caps the bar at 100%", () => {
    const w = mountWidget("goals");
    w.load({ session: session([goal("a", { current: 1500 })]) });
    expect(rows()[0]?.hasAttribute("data-complete")).toBe(true);
    expect(rows()[0]?.querySelector<HTMLElement>(".fill")?.style.width).toBe("100%");
  });

  it("updates on goals events and session updates", () => {
    const w = mountWidget("goals");
    w.load();
    expect(rows()).toHaveLength(0);
    w.receive("hypedesk:goals", [goal("a"), goal("b")]);
    expect(rows()).toHaveLength(2);
    w.emit("onSessionUpdate", { session: session([goal("c")]) });
    expect(rows().map((r) => r.dataset.goalId)).toEqual(["c"]);
  });

  it("filters by goalIds, even inactive ones", () => {
    const w = mountWidget("goals", { data: { goalIds: "b, c" } });
    w.load({ session: session([goal("a"), goal("b", { active: false }), goal("c")]) });
    expect(rows().map((r) => r.dataset.goalId)).toEqual(["b", "c"]);
  });

  it("applies settings live: layout, numbers, ids", () => {
    const w = mountWidget("goals");
    w.load({ session: session([goal("a"), goal("b")]) });
    w.receive("hypedesk:settings", {
      fieldData: {
        ...w.fieldData,
        layout: "horizontal",
        showNumbers: false,
        goalIds: "b",
        barColor: "#ff0000",
      },
    });
    expect(document.getElementById("goals")?.dataset.layout).toBe("horizontal");
    expect(rows().map((r) => r.dataset.goalId)).toEqual(["b"]);
    expect(rows()[0]?.textContent).not.toContain("250");
  });

  it("treats a malicious title as text", () => {
    const evil = "<img src=x onerror=alert(1)>";
    mountWidget("goals").load({ session: session([goal("a", { title: evil })]) });
    expect(document.querySelectorAll("#goals img")).toHaveLength(0);
    expect(rows()[0]?.textContent).toContain(evil);
  });
});
