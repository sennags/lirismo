import { useEffect, useMemo, useState } from 'react';
import { coverInk, type Chapter, type Story } from '../db';

/** Object URL for a stored cover image, revoked when it changes. */
export function useCoverUrl(blob?: Blob) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return setUrl(undefined);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** Object URL of the chapter's image. Every save hands over a new copy of the same Blob: the URL changes only with the id. */
export function useBannerUrl(chapter?: Pick<Chapter, 'bannerId' | 'bannerImage'>) {
  const id = chapter?.bannerImage && chapter.bannerId;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const image = useMemo(() => chapter?.bannerImage, [id]);
  return useCoverUrl(image);
}

type CoverProps = {
  story: Pick<Story, 'title' | 'genre' | 'coverColor' | 'coverImage'>;
  /** `fill` takes the size of the box around it (the Home's mosaic). */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'fill';
  /** An image that already has an address, in place of `coverImage`. */
  imageUrl?: string;
};

export function Cover({ story, size = 'md', imageUrl }: CoverProps) {
  const own = useCoverUrl(story.coverImage);
  const url = imageUrl ?? own;
  const ink = coverInk(story.coverColor);
  return (
    <span
      className={`cover cover-${size}`}
      style={{
        background: url ? `center / cover no-repeat url("${url}")` : story.coverColor,
        color: ink,
      }}
    >
      {!url && (
        <>
          <span className="cover-title">{story.title || 'Sem título'}</span>
          {story.genre && <span className="cover-genre">{story.genre}</span>}
        </>
      )}
    </span>
  );
}
