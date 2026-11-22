"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { addDays } from "@shared/dates";
import type { IsoDate } from "@shared/dates";
import { checkLoanWindow, LOAN_WINDOW_FIELDS, LOAN_WINDOW_MESSAGES, MAX_ADVANCE_DAYS } from "@shared/loans";
import { Button } from "@/components/ui/button";
import { CONTROL_CLASS, describedBy, Field } from "@/components/ui/field";
import { countDays, formatWeekday } from "@/lib/dates";
import { appErrorFrom, messageFromError } from "@/lib/errors";

export interface BorrowDates {
  startDate: string;
  endDate: string;
}

interface BorrowFormProps {
  /** The reader's local date. */
  today: IsoDate;
  /** The last day of the current loan, if the tool is out. Requests start after it. */
  onLoanUntil: string | null;
  /** Sends the request. A rejection shows its message in the form. */
  onSubmit: (dates: BorrowDates) => Promise<unknown>;
  onCancel: () => void;
}

type DateErrors = Partial<Record<keyof BorrowDates, string>>;

const DEFAULT_LOAN_DAYS = 3;

const firstFreeDay = (today: IsoDate, onLoanUntil: string | null): IsoDate => {
  if (onLoanUntil === null || onLoanUntil < today) return today;
  return addDays(onLoanUntil as IsoDate, 1);
};

/** Two dates and one button. The summary line says the request back in words. */
export const BorrowForm = ({ today, onLoanUntil, onSubmit, onCancel }: BorrowFormProps) => {
  const earliest = firstFreeDay(today, onLoanUntil);
  const [dates, setDates] = useState<BorrowDates>({
    startDate: earliest,
    endDate: addDays(earliest, DEFAULT_LOAN_DAYS - 1),
  });
  const [errors, setErrors] = useState<DateErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const loanWindow = checkLoanWindow({ ...dates, today });
  const hasFieldError = errors.startDate !== undefined || errors.endDate !== undefined;

  const set = (key: keyof BorrowDates, value: string): void => {
    setDates((current) => ({ ...current, [key]: value }));
    setErrors({});
    setFormError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError(null);

    if (!loanWindow.ok) {
      setErrors({ [LOAN_WINDOW_FIELDS[loanWindow.issue]]: LOAN_WINDOW_MESSAGES[loanWindow.issue] });
      return;
    }

    setPending(true);
    try {
      await onSubmit({ startDate: loanWindow.startDate, endDate: loanWindow.endDate });
    } catch (error) {
      const appError = appErrorFrom(error);
      if (appError?.field === "startDate" || appError?.field === "endDate") {
        setErrors({ [appError.field]: appError.message });
      } else {
        setFormError(messageFromError(error));
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="borrow-start" label="From" error={errors.startDate}>
          <input
            id="borrow-start"
            type="date"
            value={dates.startDate}
            min={earliest}
            max={addDays(today, MAX_ADVANCE_DAYS)}
            onChange={(event) => set("startDate", event.target.value)}
            className={CONTROL_CLASS}
            {...describedBy("borrow-start", undefined, errors.startDate)}
          />
        </Field>
        <Field id="borrow-end" label="Back by" error={errors.endDate}>
          <input
            id="borrow-end"
            type="date"
            value={dates.endDate}
            min={dates.startDate || earliest}
            onChange={(event) => set("endDate", event.target.value)}
            className={CONTROL_CLASS}
            {...describedBy("borrow-end", undefined, errors.endDate)}
          />
        </Field>
      </div>

      {/* The request in words, or what is wrong with the dates. After a failed
          submit the same reason is on the field, so it is not repeated here. */}
      {(loanWindow.ok || !hasFieldError) && (
        <p className="text-muted" aria-live="polite">
          {loanWindow.ok
            ? `${countDays(loanWindow.days)}, back by ${formatWeekday(loanWindow.endDate)}.`
            : LOAN_WINDOW_MESSAGES[loanWindow.issue]}
        </p>
      )}

      {formError && (
        <p role="alert" className="rounded-[3px] bg-alert-soft px-3.5 py-2.5 font-medium text-alert">
          {formError}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" pending={pending}>
          Ask to borrow
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
};
