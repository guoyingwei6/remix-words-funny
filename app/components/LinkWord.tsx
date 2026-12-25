import { useSetAtom } from "jotai";
import {
  isSearchOpenAtom,
  isWordDrawerOpenAtom,
  searchScopeAtom,
  searchWordAtom,
} from "~/common/store";

export function LinkWord({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  const setSearchWord = useSetAtom(searchWordAtom);
  const setSearchScope = useSetAtom(searchScopeAtom);
  const setIsSearchOpen = useSetAtom(isSearchOpenAtom);
  const setIsWordDrawerOpen = useSetAtom(isWordDrawerOpenAtom);

  const tokens = text.split(/(\s+)/);

  return (
    <span className={className}>
      {tokens.map((tok, idx) => {
        if (!tok || /^\s+$/.test(tok)) return <span key={idx}>{tok}</span>;
        const match = tok.match(/[A-Za-z][A-Za-z'-]*/);
        if (!match) return <span key={idx}>{tok}</span>;
        return (
          <span
            key={idx}
            role="button"
            tabIndex={0}
            className="wf-link-word"
            onClick={() => {
              setSearchWord(match[0].toLowerCase());
              setSearchScope("all");
              setIsSearchOpen(true);
              setIsWordDrawerOpen(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setSearchWord(match[0].toLowerCase());
                setSearchScope("all");
                setIsSearchOpen(true);
                setIsWordDrawerOpen(false);
              }
            }}
          >
            {tok}
          </span>
        );
      })}
    </span>
  );
}
