import { Button } from "@heroui/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { invalidateStudyProgressQueries } from "~/common/queryInvalidation";
import { trpcClient } from "~/common/trpc";
import { LuIcon } from "./LuIcon";

export const UnDoneWordButton = ({
  wordSlug,
  onPress,
}: {
  wordSlug: string;
  onPress?: () => void | Promise<void>;
}) => {
  const queryClient = useQueryClient();
  const unDoneWordMutation = useMutation(
    trpcClient.action.unDoneWord.mutationOptions(),
  );

  return (
    <Button
      variant="solid"
      isIconOnly
      size="sm"
      color="success"
      aria-label="取消已掌握"
      isLoading={unDoneWordMutation.isPending}
      onPress={async () => {
        await unDoneWordMutation.mutateAsync({ wordSlug });
        await invalidateStudyProgressQueries(queryClient);
        await onPress?.();
      }}
    >
      <LuIcon icon={Check} />
    </Button>
  );
};
