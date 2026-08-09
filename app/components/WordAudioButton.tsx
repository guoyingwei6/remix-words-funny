import { Button } from "@heroui/react";
import { useAtomValue } from "jotai";
import { PauseCircle, PlayCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { wordDetailSlugAtom } from "~/common/store";
import { LuIcon } from "./LuIcon";

export const WordAudioButton = ({ word }: { word: string }) => {
  const wordDetailSlug = useAtomValue(wordDetailSlugAtom);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    setIsPlaying(false);
  }, [wordDetailSlug]);

  return (
    <>
      <Button
        isIconOnly
        variant="flat"
        size="sm"
        aria-label={isPlaying ? "暂停发音" : "播放发音"}
        onPress={() => {
          const audio = audioRef.current;
          if (!audio) return;
          if (audio.paused) {
            void audio.play().catch(() => setIsPlaying(false));
          } else {
            audio.pause();
          }
        }}
      >
        <LuIcon
          className="text-primary"
          icon={isPlaying ? PauseCircle : PlayCircle}
        />
      </Button>
      <audio
        hidden
        ref={audioRef}
        onPlay={() => {
          setIsPlaying(true);
        }}
        onEnded={() => {
          setIsPlaying(false);
        }}
        onPause={() => {
          setIsPlaying(false);
        }}
        onError={() => {
          setIsPlaying(false);
        }}
        src={`https://dict.youdao.com/dictvoice?type=0&audio=${encodeURIComponent(word.trim().toLowerCase())}`}
      />
    </>
  );
};
