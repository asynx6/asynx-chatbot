import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { bootstrap } from "./lib/api";

const root = createRoot(document.getElementById("root")!);

// Saved state is loaded before the app starts, so it renders like it always has.
bootstrap()
  .then(async () => {
    const { default: App } = await import("./App");
    root.render(
      <StrictMode>
        <App />
      </StrictMode>
    );
  })
  .catch(() => {
    root.render(<p className="p-6 text-sm text-muted">Could not reach the AsynxChat server. Reload to try again.</p>);
  });
