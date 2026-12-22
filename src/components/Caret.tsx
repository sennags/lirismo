/** The text with a blinking caret stuck to its last word, so it never wraps alone. */
export function withCaret(text: string) {
  const cut = text.lastIndexOf(' ') + 1;
  return (
    <>
      {text.slice(0, cut)}
      <span className="nowrap">
        {text.slice(cut)}
        <span className="caret" aria-hidden="true" />
      </span>
    </>
  );
}
