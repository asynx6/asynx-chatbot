import { MotionConfig } from "motion/react";
import { SettingsProvider } from "@/lib/settings";
import { ToastProvider } from "@/components/ui/Toast";
import { WorkspaceProvider } from "@/lib/workspace";
import { ChatProvider } from "@/lib/chat";
import { AppShell } from "@/components/layout/AppShell";
import { ApprovalHost } from "@/components/ApprovalHost";

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <SettingsProvider>
        <ToastProvider>
          <WorkspaceProvider>
            <ChatProvider>
              <AppShell />
              <ApprovalHost />
            </ChatProvider>
          </WorkspaceProvider>
        </ToastProvider>
      </SettingsProvider>
    </MotionConfig>
  );
}
