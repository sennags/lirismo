import { Cover } from './Cover';
import './Book3D.css';

type Props = {
  title: string;
  /** Printed on a cover without an image; leave out for a bare cover. */
  genre?: string;
  coverColor: string;
  imageUrl?: string;
  /** Color of the back cover: what is seen of the binding. */
  backColor: string;
  /** Colored tabs sticking out of the pages: a book under revision. */
  tabs?: boolean;
};

/**
 * A story as a book in perspective: cover, pages and back cover. Its size
 * comes from --book-w, and the turn from --book-turn. Only a picture: the
 * title has to be written next to it.
 */
export function Book3D({ title, genre = '', coverColor, imageUrl, backColor, tabs }: Props) {
  return (
    <span className="book3d" aria-hidden="true">
      <span className="book3d-solid">
        <span className="book3d-back" style={{ background: `color-mix(in srgb, ${backColor} 60%, #14110d)` }} />
        <span className="book3d-pages" />
        {tabs && (
          <span className="book3d-tabs">
            <span />
            <span />
            <span />
          </span>
        )}
        <Cover story={{ title, genre, coverColor }} imageUrl={imageUrl} size="fill" />
      </span>
    </span>
  );
}
