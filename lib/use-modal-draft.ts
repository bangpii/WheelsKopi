"use client";

import { useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export interface ModalDraft<T> {
  form: T;
  setForm: Dispatch<SetStateAction<T>>;
  startCreate: (value?: T) => void;
  startEdit: (value: T) => void;
  preserveDraft: () => void;
  discardDraft: () => void;
}

export function useModalDraft<T>(initial: T): ModalDraft<T> {
  const [form, setForm] = useState<T>(initial);
  const draft = useRef<T | null>(null);

  const startCreate = (value: T = initial) => {
    const next = draft.current ?? value;
    draft.current = null;
    setForm(next);
  };

  const startEdit = (value: T) => {
    draft.current = null;
    setForm(value);
  };

  const preserveDraft = () => {
    draft.current = form;
  };

  const discardDraft = () => {
    draft.current = null;
    setForm(initial);
  };

  return { form, setForm, startCreate, startEdit, preserveDraft, discardDraft };
}
