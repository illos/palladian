/** Text with every match of the search marked, as Deltos's list does. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const wanted = query.trim();
  if (!wanted) return text;
  const escape = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // The whole phrase first, then its words: the server matches words.
  const parts = [wanted, ...wanted.split(/\s+/).filter((w) => w.length > 1)];
  const pieces = text.split(
    new RegExp(`(${[...new Set(parts)].map(escape).join("|")})`, "giu"),
  );
  return pieces.map((piece, index) =>
    index % 2 ? <mark key={index}>{piece}</mark> : piece,
  );
}
