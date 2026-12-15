// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { StatusDot } from "@hypedesk/ui";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";

const cls = (el: React.ReactElement) => render(el).container.querySelector("span")?.className;

test("the dot's color comes from a status, a platform, or live versus off", () => {
  expect(cls(<StatusDot status="connected" />)).toBe("hd-dot hd-dot-connected");
  expect(cls(<StatusDot status="off" />)).toBe("hd-dot hd-dot-off");
  expect(cls(<StatusDot platform="kick" />)).toBe("hd-dot hd-dot-kick");
  expect(cls(<StatusDot live />)).toBe("hd-dot hd-dot-live");
  expect(cls(<StatusDot live={false} />)).toBe("hd-dot hd-dot-off");
  expect(cls(<StatusDot />)).toBe("hd-dot");
});

test("the dot is decorative", () => {
  expect(
    render(<StatusDot live />)
      .container.querySelector("span")
      ?.getAttribute("aria-hidden"),
  ).toBe("true");
});
