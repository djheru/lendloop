"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import {
  TOOL_CATEGORIES,
  TOOL_CATEGORY_LABELS,
  TOOL_CONDITIONS,
  TOOL_CONDITION_LABELS,
  TOOL_DESCRIPTION_MAX_LENGTH,
  TOOL_NAME_MAX_LENGTH,
} from "@shared/catalog";
import type { ToolCategory } from "@shared/catalog";
import { Pegboard } from "@/components/board/pegboard";
import { ToolTag } from "@/components/board/tool-tag";
import { Button } from "@/components/ui/button";
import { CONTROL_CLASS, describedBy, Field } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import { appErrorFrom, messageFromError } from "@/lib/errors";
import { EMPTY_TOOL, validateTool } from "@/lib/tool-form";
import type { ToolFormErrors, ToolFormValues } from "@/lib/tool-form";

interface ToolFormProps {
  /** The current details when the form edits a listing. */
  initial?: ToolFormValues;
  /** What the submit button does, for example "Hang it on the board". */
  submitLabel: string;
  /** Saves the listing. A rejection shows its message in the form. */
  onSubmit: (values: ToolFormValues) => Promise<unknown>;
  onCancel: () => void;
}

const PREVIEW_NAME = "Your tool";

/** The form to list a tool or to change a listing, with a live tag next to it. */
export const ToolForm = ({ initial = EMPTY_TOOL, submitLabel, onSubmit, onCancel }: ToolFormProps) => {
  const [values, setValues] = useState<ToolFormValues>(initial);
  const [errors, setErrors] = useState<ToolFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const set = <K extends keyof ToolFormValues>(key: K, value: ToolFormValues[K]): void => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError(null);

    const found = validateTool(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setPending(true);
    try {
      await onSubmit({ ...values, name: values.name.trim(), description: values.description.trim() });
    } catch (error) {
      const appError = appErrorFrom(error);
      if (appError?.field === "name" || appError?.field === "description") {
        setErrors({ [appError.field]: appError.message });
      } else {
        setFormError(messageFromError(error));
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-8 sm:grid-cols-[minmax(0,1fr)_11rem]">
      <div className="flex flex-col gap-5">
        <Field id="tool-name" label="Name" hint="What a neighbor would call it." error={errors.name}>
          <input
            id="tool-name"
            type="text"
            value={values.name}
            onChange={(event) => set("name", event.target.value)}
            maxLength={TOOL_NAME_MAX_LENGTH}
            autoComplete="off"
            className={CONTROL_CLASS}
            {...describedBy("tool-name", "hint", errors.name)}
          />
        </Field>

        <Field id="tool-category" label="Category">
          <select
            id="tool-category"
            value={values.category}
            onChange={(event) => set("category", event.target.value as ToolCategory)}
            className={CONTROL_CLASS}
          >
            {TOOL_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {TOOL_CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </Field>

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Condition</legend>
          <div className="grid grid-cols-3 gap-2">
            {TOOL_CONDITIONS.map((condition) => (
              <label
                key={condition}
                className={cx(
                  "flex min-h-11 cursor-pointer items-center justify-center rounded-[3px] border-[1.5px] px-2 text-center text-sm font-semibold",
                  "has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-ink",
                  values.condition === condition
                    ? "border-ink bg-ink text-surface"
                    : "border-line hover:border-muted",
                )}
              >
                <input
                  type="radio"
                  name="tool-condition"
                  value={condition}
                  checked={values.condition === condition}
                  onChange={() => set("condition", condition)}
                  className="sr-only"
                />
                {TOOL_CONDITION_LABELS[condition]}
              </label>
            ))}
          </div>
        </fieldset>

        <Field
          id="tool-description"
          label="Description"
          hint={`Optional. What comes with it, and what to know. ${values.description.length} of ${TOOL_DESCRIPTION_MAX_LENGTH} characters.`}
          error={errors.description}
        >
          <textarea
            id="tool-description"
            rows={3}
            value={values.description}
            onChange={(event) => set("description", event.target.value)}
            className={cx(CONTROL_CLASS, "resize-y")}
            {...describedBy("tool-description", "hint", errors.description)}
          />
        </Field>

        {formError && (
          <p role="alert" className="rounded-[3px] bg-alert-soft px-3.5 py-2.5 font-medium text-alert">
            {formError}
          </p>
        )}

        <div className="mt-1 flex flex-wrap gap-3">
          <Button type="submit" pending={pending}>
            {submitLabel}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>

      {/* A preview only. The form fields already say everything that it shows. */}
      <div aria-hidden="true" className="hidden sm:block">
        <Pegboard framed className="px-3! py-7!">
          <ul>
            <ToolTag name={values.name.trim() || PREVIEW_NAME} category={values.category} />
          </ul>
        </Pegboard>
      </div>
    </form>
  );
};
