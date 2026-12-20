import { Fragment, type ReactNode } from 'react';

/**
 * Shows our own documents (docs/partners). Only what those files use: headings, paragraphs,
 * lists, tables, code blocks, bold, code and links. Text is never put in as HTML.
 */
const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/;

function inline(text: string): ReactNode {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    const [, label, href = ''] = link ?? [];
    if (!link) return <Fragment key={i}>{part}</Fragment>;
    if (/^https:\/\//.test(href))
      return (
        <a key={i} href={href} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      );
    // Links between the guides; anything else in the repository is only named.
    const guide = /^([a-z-]+)\.md$/.exec(href);
    return guide ? (
      <a key={i} href={`/partners/${guide[1]}`}>
        {label}
      </a>
    ) : (
      <Fragment key={i}>{label}</Fragment>
    );
  });
}

const cells = (row: string) =>
  row
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  const take = (ok: (l: string) => boolean) => {
    const got: string[] = [];
    while (i < lines.length && ok(lines[i] ?? '')) got.push(lines[i++] ?? '');
    return got;
  };
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const key = i;
    if (!line.trim() || /^# /.test(line)) i++;
    else if (line.startsWith('```')) {
      i++;
      const code = take((l) => !l.startsWith('```')).join('\n');
      i++;
      out.push(
        <pre
          key={key}
          tabIndex={0}
          className="my-3 overflow-x-auto rounded-md border border-line bg-surface p-3 text-sm"
        >
          <code>{code}</code>
        </pre>,
      );
    } else if (/^#{2,3} /.test(line)) {
      i++;
      const text = line.replace(/^#+ /, '');
      out.push(
        line.startsWith('### ') ? (
          <h3 key={key} className="mt-5 font-semibold">
            {inline(text)}
          </h3>
        ) : (
          <h2 key={key}>{inline(text)}</h2>
        ),
      );
    } else if (line.startsWith('|')) {
      const [head = '', , ...rows] = take((l) => l.startsWith('|'));
      out.push(
        <div
          key={key}
          className="my-3 overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label={cells(head).join(', ')}
        >
          <table className="w-full text-sm">
            <thead>
              <tr>
                {cells(head).map((c, k) => (
                  <th key={k} className="border-b border-line px-3 py-2 text-left">
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, k) => (
                <tr key={k}>
                  {cells(r).map((c, n) => (
                    <td key={n} className="border-b border-line px-3 py-2 align-top">
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (/^(- |\d+\. )/.test(line)) {
      const numbered = /^\d/.test(line);
      const items = take((l) => /^(- |\d+\. | {2,}\S)/.test(l)).reduce<string[]>((a, l) => {
        if (/^ /.test(l)) a[a.length - 1] += ` ${l.trim()}`;
        else a.push(l.replace(/^(- |\d+\. )/, ''));
        return a;
      }, []);
      const list = items.map((x, k) => <li key={k}>{inline(x)}</li>);
      out.push(
        numbered ? (
          <ol key={key} className="mt-2 list-decimal space-y-1 pl-5">
            {list}
          </ol>
        ) : (
          <ul key={key}>{list}</ul>
        ),
      );
    } else {
      const text = take((l) => !!l.trim() && !/^(#|\||```|- |\d+\. )/.test(l)).join(' ');
      out.push(<p key={key}>{inline(text)}</p>);
    }
  }
  return <>{out}</>;
}
