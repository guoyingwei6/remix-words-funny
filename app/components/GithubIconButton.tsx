import { Button, Image } from "@heroui/react";
import { useAppTheme } from "~/hooks/useAppTheme";

export const GithubIconButton = () => {
  const { isDarkMode } = useAppTheme();

  return (
    <a
      href="https://github.com/guoyingwei6/remix-words-funny/tree/serverless"
      target="_blank"
      rel="noreferrer"
    >
      <Button variant="light" isIconOnly aria-label="查看 GitHub 源码">
        <Image
          alt="github"
          src={isDarkMode ? "/svgs/github_dark.svg" : "/svgs/github_light.svg"}
          width={18}
        />
      </Button>
    </a>
  );
};
