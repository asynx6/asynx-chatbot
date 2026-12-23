import { createContext, useContext } from "react";

export interface ShellCtx {
  isMobile: boolean;
  collapsed: boolean;
  toggleSidebar: () => void;
  openDrawer: () => void;
  focusSearch: () => void;
  newChat: () => void;
}
export const ShellContext = createContext<ShellCtx>({ isMobile: false, collapsed: false, toggleSidebar: () => {}, openDrawer: () => {}, focusSearch: () => {}, newChat: () => {} });
export const useShell = () => useContext(ShellContext);
