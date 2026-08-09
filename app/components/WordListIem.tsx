import { Button } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import {
  isWordDetailPanelDrawerOpenAtom,
  wordDetailSlugAtom,
} from "~/common/store";
import { trpcClient } from "~/common/trpc";
import { IWordItem } from "~/common/types";
import { useMobile } from "~/hooks/useMobile";
import { DoneWordButton } from "./DoneWordButton";
import { UnDoneWordButton } from "./UnDoneWordButton";

export const WordListIem = ({ item }: { item: IWordItem }) => {
  const setWordDetailSlug = useSetAtom(wordDetailSlugAtom);
  const setIsWordDetailPanelDrawerOpen = useSetAtom(
    isWordDetailPanelDrawerOpenAtom,
  );
  const { isMobile } = useMobile();

  const {
    Book,
    Word: { slug: wordSlug, word },
  } = item;
  const bookName = Book?.name;

  const getIsWordDoneQuery = useQuery(
    trpcClient.loader.getIsWordDone.queryOptions(
      {
        wordSlug,
      },
      { enabled: !!wordSlug },
    ),
  );

  const isWordDone = !!getIsWordDoneQuery.data?.isWordDone;

  const renderAction = () => {
    if (getIsWordDoneQuery.isFetching) {
      return (
        <Button
          variant="light"
          isIconOnly
          size="sm"
          isLoading
          color="warning"
        />
      );
    }

    if (!isWordDone) {
      return (
        <DoneWordButton
          wordSlug={wordSlug}
        />
      );
    }

    return (
      <UnDoneWordButton
        wordSlug={wordSlug}
      />
    );
  };

  return (
    <div
      className="border-foreground-100 hover:bg-primary-50 box-border flex h-20 cursor-pointer items-center justify-between border-b px-6"
      onClick={() => {
        setWordDetailSlug(wordSlug);
        isMobile && setIsWordDetailPanelDrawerOpen(true);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          setWordDetailSlug(wordSlug);
          isMobile && setIsWordDetailPanelDrawerOpen(true);
        }
      }}
    >
      <div className="flex flex-col justify-center gap-1">
        <div className="font-merriweathers text-4xl">{word}</div>
        {!!bookName && (
          <small className="text-foreground-400">{bookName}</small>
        )}
      </div>
      <div
        className="shrink-0"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {renderAction()}
      </div>
    </div>
  );
};
