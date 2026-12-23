// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import type { FieldData, Fields } from "@hypedesk/overlay-runtime";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test } from "vitest";
import "../../../src/lib/i18n.ts";
import { WidgetFieldsForm } from "../../../src/features/overlays/OverlayFieldsForm.tsx";
import { CoreError } from "../../../src/lib/messages.ts";
import { settle } from "../../support/helpers.ts";

const fields: Fields = {
  many: { type: "sound-input", label: "Sounds", value: "", multiple: true },
  one: { type: "image-input", label: "Image", value: "" },
};

/** The last values the form was given. */
let shown: FieldData;
function Form({ onSave }: { onSave: () => Promise<void> }) {
  const saved = { many: ["a.mp3"], one: "" } as unknown as FieldData;
  const [values, setValues] = useState(saved);
  shown = values;
  return (
    <WidgetFieldsForm
      fields={fields}
      values={values}
      onChange={(name, v) => setValues((prev) => ({ ...prev, [name]: v }) as FieldData)}
      dirty
      media={[]}
      onSave={onSave}
      onDiscard={async () => setValues(saved)}
      onButton={async () => {}}
    />
  );
}
const setup = (onSave: () => Promise<void> = async () => {}) => render(<Form onSave={onSave} />);
const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

test("a media field keeps what is typed, commas and spaces included, and tidies it on blur (#517)", async () => {
  setup();
  fireEvent.change(input("Sounds"), { target: { value: "a.mp3," } });
  expect(input("Sounds").value).toBe("a.mp3,");
  fireEvent.change(input("Sounds"), { target: { value: "a.mp3,  my b.mp3 " } });
  expect(input("Sounds").value).toBe("a.mp3,  my b.mp3 ");
  // The draft (preview, Save) always has the clean value.
  expect(shown.many).toEqual(["a.mp3", "my b.mp3"]);
  fireEvent.blur(input("Sounds"));
  expect(input("Sounds").value).toBe("a.mp3, my b.mp3");

  fireEvent.change(input("Image"), { target: { value: "my " } });
  expect(input("Image").value).toBe("my ");
  expect(shown.one).toBe("my");

  // A value set from outside wins over the text typed.
  fireEvent.change(input("Sounds"), { target: { value: "x, " } });
  fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  await settle();
  expect(input("Sounds").value).toBe("a.mp3");
});

test("a save the core rejects lists its reasons by field (#517)", async () => {
  setup(async () => {
    throw new CoreError("widget.invalidSettings", undefined, 400, {
      issues: [{ field: "one", message: "no such file" }],
    });
  });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await settle();
  expect(screen.getByRole("alert").textContent).toContain("Image: no such file");
});

test("a save that fails without field reasons says why (#517)", async () => {
  setup(async () => {
    throw new CoreError("json_required", undefined, 415);
  });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await settle();
  expect(screen.getByRole("alert").textContent).toContain("code: json_required");
});
