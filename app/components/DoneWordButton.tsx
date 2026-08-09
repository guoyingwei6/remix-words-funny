import { Button } from "@heroui/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { invalidateStudyProgressQueries } from "~/common/queryInvalidation";
import { trpcClient } from "~/common/trpc";
import { LuIcon } from "./LuIcon";

export const DoneWordButton = ({
  wordSlug,
  onPress,
}: {
  wordSlug: string;
  onPress?: () => void | Promise<void>;
}) => {
  const queryClient = useQueryClient();
  const doneWordMutation = useMutation(
    trpcClient.action.doneWord.mutationOptions(),
  );

  return (
    <Button
      variant="light"
      isIconOnly
      size="sm"
      aria-label="标记为已掌握"
      isLoading={doneWordMutation.isPending}
      onPress={async () => {
        await doneWordMutation.mutateAsync({ wordSlug });
        await invalidateStudyProgressQueries(queryClient);
        await onPress?.();
      }}
    >
      <LuIcon icon={Check} />
    </Button>
  );
};
