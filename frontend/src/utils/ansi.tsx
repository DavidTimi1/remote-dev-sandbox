import React from 'react';

interface AnsiSegment {
  text: string;
  colorClass: string;
}

export function renderAnsiText(text: string): React.ReactNode {
  if (!text) return '';

  const ESC = String.fromCharCode(27);
  const ansiRegex = new RegExp(`${ESC}\\[([0-9;]+)m([^${ESC}]*)`, 'g');
  const result: AnsiSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = ansiRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      result.push({ text: text.substring(lastIndex, match.index), colorClass: '' });
    }

    const codes = match[1].split(';');
    let colorClass = '';

    for (const code of codes) {
      switch (code) {
        case '1': colorClass += ' ansi-bold'; break;
        case '30': colorClass += ' ansi-black'; break;
        case '31': colorClass += ' ansi-red'; break;
        case '32': colorClass += ' ansi-green'; break;
        case '33': colorClass += ' ansi-yellow'; break;
        case '34': colorClass += ' ansi-blue'; break;
        case '35': colorClass += ' ansi-magenta'; break;
        case '36': colorClass += ' ansi-cyan'; break;
        case '37': colorClass += ' ansi-white'; break;
        default: break;
      }
    }

    result.push({ text: match[2], colorClass: colorClass.trim() });
    lastIndex = ansiRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    result.push({ text: text.substring(lastIndex), colorClass: '' });
  }

  return result.map((item, idx) => (
    <span key={idx} className={item.colorClass || undefined}>
      {item.text}
    </span>
  ));
}

