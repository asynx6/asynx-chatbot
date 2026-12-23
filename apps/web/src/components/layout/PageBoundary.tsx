import { Component, type ReactNode } from "react";

/** A page that cannot load (offline, or replaced by a newer build) offers a reload instead of blanking the app. */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p>This page could not be loaded.</p>
        <button type="button" className="underline" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
