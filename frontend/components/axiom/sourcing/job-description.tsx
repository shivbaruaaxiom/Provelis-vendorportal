'use client';

import { type ReactNode } from 'react';

/**
 * JobDiva stores the raw JOBDESCRIPTION / POSTINGDESCRIPTION verbatim. In
 * practice recruiters paste markdown-ish text that arrives flattened — newlines
 * collapsed to spaces, with embedded `**bold**` and `#` / `##` heading markers.
 * Rendering it raw exposes those symbols to the user (Shiv: "a frontend user
 * should never be able to see something like this").
 *
 * This is a deliberately small, dependency-free renderer. It is NOT a full
 * markdown parser — the source is too degraded to reconstruct perfectly — but it
 * reliably strips the raw markers and produces clean, structured prose: bold
 * emphasis, sub-headings, and bullet / numbered lists.
 */

// Inline emphasis: **bold**, __bold__, *italic*, _italic_, `code`.
function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*]+)\*|(?<![A-Za-z0-9])_([^_]+)_(?![A-Za-z0-9])/g;
  let last = 0;
  let key = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    if (match[1] !== undefined || match[2] !== undefined) {
      nodes.push(
        <strong key={key++} className="font-semibold text-foreground">
          {match[1] ?? match[2]}
        </strong>,
      );
    } else if (match[3] !== undefined) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {match[3]}
        </code>,
      );
    } else {
      nodes.push(<em key={key++}>{match[4] ?? match[5]}</em>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

// A `#`-marked heading is flattened into its body text with no terminator, so we
// fall back to heuristics to recover a short heading: a leading colon-label, a
// short first sentence, or a word cap.
function splitHeading(text: string): [string, string] {
  const trimmed = text.trim();

  const colon = trimmed.indexOf(':');
  if (colon > 0 && colon <= 48) {
    return [trimmed.slice(0, colon).trim(), trimmed.slice(colon + 1).trim()];
  }

  const period = trimmed.search(/\.\s/);
  if (period > 0 && period <= 64) {
    return [trimmed.slice(0, period).trim(), trimmed.slice(period + 1).trim()];
  }

  const words = trimmed.split(/\s+/);
  if (words.length > 6) {
    return [words.slice(0, 6).join(' '), words.slice(6).join(' ')];
  }
  return [trimmed, ''];
}

function parseBlocks(raw: string): ReactNode[] {
  let text = raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  // Force each ATX heading marker onto its own line.
  text = text.replace(/\s*(#{1,6})[ \t]+/g, '\n$1 ');
  // Normalize bullet glyphs to a markdown dash on its own line.
  text = text.replace(/\s*[•·▪◦]\s*/g, '\n- ');

  const lines = text.split('\n').map((line) => line.trim());
  const out: ReactNode[] = [];
  let listBuf: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let key = 0;

  const flushList = () => {
    if (listType && listBuf.length > 0) {
      const items = listBuf.map((item, i) => <li key={i}>{renderInline(item)}</li>);
      out.push(
        listType === 'ul' ? (
          <ul key={key++} className="list-disc space-y-1 pl-5">
            {items}
          </ul>
        ) : (
          <ol key={key++} className="list-decimal space-y-1 pl-5">
            {items}
          </ol>
        ),
      );
    }
    listBuf = [];
    listType = null;
  };

  for (const line of lines) {
    if (!line) continue;

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);

    if (heading) {
      flushList();
      const [title, body] = splitHeading(heading[2]);
      out.push(
        <p key={key++} className="mt-1 text-[0.9rem] font-semibold text-foreground">
          {renderInline(title)}
        </p>,
      );
      if (body) out.push(<p key={key++}>{renderInline(body)}</p>);
    } else if (bullet) {
      if (listType !== 'ul') flushList();
      listType = 'ul';
      listBuf.push(bullet[1]);
    } else if (numbered) {
      if (listType !== 'ol') flushList();
      listType = 'ol';
      listBuf.push(numbered[1]);
    } else {
      flushList();
      out.push(<p key={key++}>{renderInline(line)}</p>);
    }
  }
  flushList();

  return out;
}

export function JobDescription({ text }: { text: string }) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return null;
  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-muted-foreground">
      {blocks}
    </div>
  );
}
