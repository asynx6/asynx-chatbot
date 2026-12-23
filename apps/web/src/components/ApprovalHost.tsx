import { useSyncExternalStore } from "react";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { approvals } from "@/lib/approvals";

export function ApprovalHost() {
  const item = useSyncExternalStore(approvals.subscribe, approvals.current);
  return (
    <ConfirmDialog
      open={!!item}
      // Confirming also closes the dialog; the second call is ignored because the question is already settled.
      onClose={() => item && approvals.settle(item, false)}
      onConfirm={() => item && approvals.settle(item, true)}
      title={item?.title ?? ""}
      description={item?.description ?? ""}
      confirmLabel="Allow"
    />
  );
}
