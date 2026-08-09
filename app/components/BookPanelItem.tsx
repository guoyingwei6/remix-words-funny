import { Button, cn, Image } from "@heroui/react";
import { useMutation } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { Star } from "lucide-react";
import { href, Link, useParams, useRevalidator } from "react-router";
import {
  isBooksPanelDrawerOpenAtom,
  searchWordAtom,
  wordDetailSlugAtom,
} from "~/common/store";
import { trpcClient } from "~/common/trpc";
import { IBookItem } from "~/common/types";
import { LuIcon } from "./LuIcon";

const ratio = 251 / 388;

export const BookPanelItem = ({
  item,
  isBookStar,
}: {
  item: IBookItem;
  isBookStar: boolean;
}) => {
  const { bookSlug = "" } = useParams<{ bookSlug: string }>();
  const setSearchWord = useSetAtom(searchWordAtom);
  const setWordDetailSlug = useSetAtom(wordDetailSlugAtom);
  const setIsBooksPanelDrawerOpen = useSetAtom(isBooksPanelDrawerOpenAtom);
  const { revalidate } = useRevalidator();
  const isActive = bookSlug === item.slug;

  const starBookMutation = useMutation(
    trpcClient.action.starBook.mutationOptions(),
  );
  const unStarBookMutation = useMutation(
    trpcClient.action.unStarBook.mutationOptions(),
  );

  return (
    <div
      className={cn(
        "group border-foreground-100 hover:bg-primary-50 flex h-20 items-center justify-between border-b px-4",
        isActive && "border-b-primary bg-primary-50",
      )}
    >
      <Link
        to={href("/:bookSlug/words", { bookSlug: item.slug })}
        className="flex min-w-0 flex-1 items-center gap-4"
        onClick={() => {
          setSearchWord("");
          setWordDetailSlug("");
          setIsBooksPanelDrawerOpen(false);
        }}
      >
        <Image
          radius="none"
          alt={item.slug}
          src={item.cover || `/books/${item.slug}.webp`}
          height={60}
          width={60 * ratio}
        />
        <div className="flex min-w-0 flex-col">
          <div className="w-50 truncate">{item.name}</div>
          <small className="text-primary">{item.wordsCount}个单词</small>
        </div>
      </Link>
      <div className="ml-2 shrink-0">
        <Button
          isIconOnly
          size="sm"
          variant="light"
          aria-label={isBookStar ? `取消收藏${item.name}` : `收藏${item.name}`}
          isLoading={starBookMutation.isPending || unStarBookMutation.isPending}
          onPress={async () => {
            if (isBookStar) {
              await unStarBookMutation.mutateAsync({ bookSlug: item.slug });
            } else {
              await starBookMutation.mutateAsync({ bookSlug: item.slug });
            }
            revalidate();
          }}
        >
          <LuIcon
            className={cn(
              "text-foreground-500",
              isBookStar && "fill-warning text-warning",
            )}
            icon={Star}
          />
        </Button>
      </div>
    </div>
  );
};
