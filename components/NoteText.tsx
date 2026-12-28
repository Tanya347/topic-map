/** Note text with its web addresses turned into links. Only http and https are linked. */
export function NoteText({ text }: { text: string }) {
  return (
    <p className="note">
      {text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) =>
        i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part)}
    </p>
  )
}

export const linksIn = (text: string) => [...new Set(text.match(/https?:\/\/[^\s<>"]+/g) ?? [])]
