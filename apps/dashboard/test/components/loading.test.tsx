// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Loading } from "../../src/components/Loading.tsx";

test("a skeleton announced with the translated loading label", () => {
  render(<Loading lines={2} />);
  const status = screen.getByRole("status");
  expect(status.getAttribute("aria-label")).toBe("Loading…");
  expect(status.querySelectorAll(".hd-skeleton-line")).toHaveLength(2);
});
