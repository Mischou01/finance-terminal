import { createContext, useContext } from "react";

/** Lets any table cell open a ticker without threading callbacks through every view. */
export const OpenSymbol = createContext<(symbol: string) => void>(() => {});

export function useOpenSymbol() {
  return useContext(OpenSymbol);
}
