import { useEffect, useRef, type ReactNode } from "react";
import { useI18n } from "../i18n";

/** A native modal dialog: it traps focus and closes on Escape. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="dialog" aria-label={title} onClose={onClose}>
      <div className="row spread">
        <h2>{title}</h2>
        <button type="button" className="ghost small" aria-label={t.common.close} onClick={onClose}>✕</button>
      </div>
      {children}
    </dialog>
  );
}
