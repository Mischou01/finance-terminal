import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { sparkApi } from "./api";

/** One batched spark request per table, keyed on the exact symbol set. */
export function useSparks(symbols: string[], range = "1mo") {
  const key = [...symbols].sort().join(",");
  return useQuery({
    queryKey: ["sparks", key, range],
    queryFn: () => sparkApi.many(symbols, range),
    enabled: symbols.length > 0,
    staleTime: 5 * 60_000,
  });
}

/** Hold a value still until typing stops, so a search box costs one request, not ten. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [held, setHeld] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setHeld(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return held;
}
