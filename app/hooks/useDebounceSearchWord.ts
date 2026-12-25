import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { searchWordAtom } from "~/common/store";

export const useDebounceSearchWord = () => {
  const raw = useAtomValue(searchWordAtom);
  const [debounced, setDebounced] = useState(raw);

  useEffect(() => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setDebounced("");
      return;
    }
    const timer = window.setTimeout(() => setDebounced(trimmed), 200);
    return () => window.clearTimeout(timer);
  }, [raw]);

  return { searchWord: debounced };
};
