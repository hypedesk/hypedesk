// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { PlatformIcon } from "@hypedesk/ui";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";

test("has a default 1em size, so an unstyled parent cannot stretch it (#335)", () => {
  const { container } = render(<PlatformIcon platform="twitch" label="Twitch" />);
  const svg = container.querySelector("svg");
  expect(svg?.getAttribute("width")).toBe("1em");
  expect(svg?.getAttribute("height")).toBe("1em");
  expect(svg?.getAttribute("aria-label")).toBe("Twitch");
});
