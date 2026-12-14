/** DEC-93: a link only where the user may open the page. */
export function RecordLink({ may, href, text }: { may: boolean; href: string; text: string }) {
  return may ? (
    <a className="b nowrap" href={href}>
      {text}
    </a>
  ) : (
    <span className="b nowrap">{text}</span>
  );
}
