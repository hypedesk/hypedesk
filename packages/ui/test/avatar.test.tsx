// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { Avatar } from "@hypedesk/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

test("shows the picture lazily and sends no Referer", () => {
  const { container } = render(<Avatar src="https://cdn.example/a.jpg" name="Ana Bell" />);
  const img = container.querySelector("img");
  expect(img?.getAttribute("src")).toBe("https://cdn.example/a.jpg");
  expect(img?.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(img?.getAttribute("loading")).toBe("lazy");
});

test("shows initials without a picture", () => {
  render(<Avatar name="ana" />);
  expect(screen.getByText("AN")).toBeTruthy();
});

test("falls back to initials when the picture fails, and retries a new URL", () => {
  const { container, rerender } = render(<Avatar src="https://cdn.example/old.jpg" name="ana" />);
  fireEvent.error(container.querySelector("img") as HTMLImageElement);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("AN")).toBeTruthy();
  rerender(<Avatar src="https://cdn.example/new.jpg" name="ana" />);
  expect(container.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/new.jpg");
});

test("initials never split an emoji, and a missing name shows ?", () => {
  const { rerender } = render(<Avatar name="😀ana" />);
  expect(screen.getByText("😀A")).toBeTruthy();
  rerender(<Avatar name="" />);
  expect(screen.getByText("?")).toBeTruthy();
  rerender(<Avatar />);
  expect(screen.getByText("?")).toBeTruthy();
});
