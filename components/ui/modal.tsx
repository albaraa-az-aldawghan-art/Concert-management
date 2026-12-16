"use client";

/* النافذة: لوح سفلي على الجوّال وحوار في المنتصف على الشاشات، ونافذة تأكيد الحذف. */
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
  /** Confirmation for selection dialogs which do not contain a saveable form. */
  confirmClose?: boolean;
}

const sizes = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-2xl",
};

let bodyLocks = 0;
let previousBodyOverflow = "";

export function Modal(props: ModalProps) {
  if (!props.open || typeof document === "undefined") return null;
  return createPortal(<OpenModal {...props} />, document.body);
}

function OpenModal({ onClose, title, children, className, size = "md", confirmClose = false }: ModalProps) {
  const [showExitPrompt, setShowExitPrompt] = useState(false);
  const dirtyRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);


  function requestClose() {
    if (confirmClose || (dirtyRef.current && panelRef.current?.querySelector("form"))) setShowExitPrompt(true);
    else onClose();
  }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const panels = document.querySelectorAll("[data-modal-panel], [role=dialog]");
      if (panels[panels.length - 1] !== panelRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (showExitPrompt) setShowExitPrompt(false);
      else requestClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  });

  function saveBeforeClose() {
    const form = panelRef.current?.querySelector("form") as HTMLFormElement | null;
    setShowExitPrompt(false);
    form?.requestSubmit();
  }
  useEffect(() => {
    if (bodyLocks === 0) previousBodyOverflow = document.body.style.overflow;
    bodyLocks++;
    document.body.style.overflow = "hidden";
    return () => {
      bodyLocks--;
      if (bodyLocks === 0) document.body.style.overflow = previousBodyOverflow;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex h-dvh items-end sm:items-center justify-center sm:p-4">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px] anim-fade-in"
        onClick={requestClose}
      />
      {/* Bottom sheet on phones, centered dialog on larger screens */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-modal-panel=""
        inert={showExitPrompt}
        onInputCapture={() => { dirtyRef.current = true; }}
        onChangeCapture={() => { dirtyRef.current = true; }}
        className={cn(
          "relative min-w-0 w-full bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl z-10 max-h-[calc(100dvh-max(1rem,env(safe-area-inset-top)))] sm:max-h-[90dvh] overflow-y-auto overscroll-contain",
          "anim-slide-up sm:anim-scale-in",
          "pb-[env(safe-area-inset-bottom)]",
          sizes[size],
          className
        )}
      >
        {/* Grab handle — visual affordance on phones only */}
        <div className="sm:hidden pt-2.5 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-slate-200" />
        </div>
        {title && (
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white/95 backdrop-blur-sm z-10">
            <h2 className="min-w-0 break-words text-lg font-bold text-slate-800">{title}</h2>
            <button
              type="button"
              onClick={requestClose}
              className="p-2 -m-1 rounded-lg hover:bg-slate-100 active:bg-slate-200 text-slate-500 transition-colors"
              aria-label="إغلاق"
            >
              <X size={18} />
            </button>
          </div>
        )}
        <div className="min-w-0 break-words p-4 sm:p-5">{children}</div>
      </div>
        {showExitPrompt && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/35 p-4">
            <div role="alertdialog" aria-modal="true" aria-label="تأكيد إغلاق النافذة" className="max-h-full w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
              <h3 className="font-bold text-slate-800">{confirmClose ? "هل تريد البقاء أم المغادرة؟" : "لديك بيانات غير محفوظة"}</h3>
              <p className="mt-2 text-sm text-slate-500">{confirmClose ? "البقاء يحافظ على البحث والعملاء المحددين. المغادرة تغلق نافذة التصدير." : "هل تريد حفظ البيانات، متابعة التعديل، أم إلغاء التغييرات؟"}</p>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => { dirtyRef.current = false; setShowExitPrompt(false); onClose(); }} className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700">{confirmClose ? "المغادرة" : "إلغاء التغييرات"}</button>
                <button type="button" onClick={() => setShowExitPrompt(false)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700">{confirmClose ? "البقاء" : "متابعة التعديل"}</button>
                {!confirmClose && <button type="button" onClick={saveBeforeClose} className="rounded-xl bg-[#1C2D50] px-3 py-2 text-sm font-semibold text-white">حفظ</button>}
              </div>
            </div>
          </div>
        )}
    </div>
  );
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "تأكيد",
  cancelLabel = "إلغاء",
  variant = "danger",
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
}) {
  const confirmClass =
    variant === "danger"
      ? "bg-red-600 hover:bg-red-700 text-white"
      : "bg-[#1C2D50] hover:bg-[#111D35] text-white";

  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <p className="text-sm text-slate-600 mb-6">{message}</p>
      <div className="flex gap-3 justify-end">
        <button
          onClick={onClose}
          className="px-4 py-2 min-h-[42px] rounded-xl text-sm font-semibold bg-slate-100 hover:bg-slate-200 active:scale-[0.98] text-slate-700 transition-all"
        >
          {cancelLabel}
        </button>
        <button
          onClick={onConfirm}
          disabled={loading}
          className={cn(
            "px-4 py-2 min-h-[42px] rounded-xl text-sm font-semibold transition-all active:scale-[0.98] disabled:opacity-50",
            confirmClass
          )}
        >
          {loading ? "جارٍ التنفيذ..." : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
