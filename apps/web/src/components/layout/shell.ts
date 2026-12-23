import { createContext, useContext } from "react";

export const ShellContext = createContext({ isMobile: false, openDrawer: () => {} });
export const useShell = () => useContext(ShellContext);
