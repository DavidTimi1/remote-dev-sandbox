import React, { useState } from 'react';
import { getFileIconMeta } from '../../utils/treeBuilder';
import type { ApiCallFn, SearchFileGroup } from '../../types/ide';

interface SearchPanelProps {
  apiCall: ApiCallFn;
  onOpenFileAtLine: (path: string, line: number) => void;
}

export default function SearchPanel({ apiCall, onOpenFileAtLine }: SearchPanelProps) {
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [results, setResults] = useState<SearchFileGroup[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  async function handleSearch(e?: React.FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setHasSearched(true);
    const res = await apiCall(
      `/api/files/search?q=${encodeURIComponent(q)}&regex=${useRegex}&case_sensitive=${caseSensitive}`
    );
    setSearching(false);
    if (!res.error) {
      setResults(res.results || []);
    }
  }

  const totalMatches = results.reduce((sum, r) => sum + (r.matches?.length || 0), 0);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="h-[35px] px-4 flex items-center justify-between flex-shrink-0 select-none">
        <span className="text-[11px] font-normal tracking-[0.04em] uppercase text-[var(--vscode-fg)]">
          Search
        </span>
      </div>

      <form onSubmit={handleSearch} className="px-3 pb-2 border-b border-[var(--vscode-border)]">
        <div className="flex items-center bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus-within:border-[var(--vscode-focus-border)] rounded-[2px] h-[26px] px-1.5">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="flex-1 bg-transparent text-[13px] text-[var(--vscode-fg-active)] placeholder-[var(--vscode-fg-placeholder)] outline-none min-w-0"
          />
          <button
            type="button"
            onClick={() => setCaseSensitive((v) => !v)}
            title="Match Case"
            className={`w-[20px] h-[20px] rounded-[2px] flex items-center justify-center text-[12px] cursor-pointer ${
              caseSensitive
                ? 'bg-[var(--vscode-accent)] text-white'
                : 'text-[var(--vscode-fg-muted)] hover:bg-[var(--vscode-bg-hover)]'
            }`}
          >
            <i className="codicon codicon-case-sensitive text-[13px]" />
          </button>
          <button
            type="button"
            onClick={() => setUseRegex((v) => !v)}
            title="Use Regular Expression"
            className={`w-[20px] h-[20px] rounded-[2px] flex items-center justify-center text-[12px] ml-0.5 cursor-pointer ${
              useRegex
                ? 'bg-[var(--vscode-accent)] text-white'
                : 'text-[var(--vscode-fg-muted)] hover:bg-[var(--vscode-bg-hover)]'
            }`}
          >
            <i className="codicon codicon-regex text-[13px]" />
          </button>
        </div>
        {hasSearched && (
          <div className="mt-1.5 text-[11px] text-[var(--vscode-fg-muted)]">
            {searching
              ? 'Searching...'
              : `${totalMatches} result${totalMatches === 1 ? '' : 's'} in ${results.length} file${results.length === 1 ? '' : 's'}`}
          </div>
        )}
      </form>

      <div className="flex-1 overflow-y-auto py-1">
        {results.map((group) => {
          const iconMeta = getFileIconMeta(group.path);
          const fileName = group.path.split('/').pop();
          return (
            <div key={group.path} className="mb-1">
              <div className="h-[22px] px-2.5 flex items-center justify-between text-[12px] font-medium text-[var(--vscode-fg)]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <i
                    className={`codicon ${iconMeta.icon} text-[13px] flex-shrink-0`}
                    style={{ color: iconMeta.color }}
                  />
                  <span className="truncate">{fileName}</span>
                  <span className="text-[11px] text-[var(--vscode-fg-muted)] truncate">
                    {group.path}
                  </span>
                </div>
                <span className="text-[10px] px-1.5 rounded-full bg-[#313131] text-[var(--vscode-fg)] flex-shrink-0">
                  {group.matches.length}
                </span>
              </div>
              {group.matches.map((m, idx) => (
                <div
                  key={`${group.path}-${m.line}-${idx}`}
                  onClick={() => onOpenFileAtLine(group.path, m.line)}
                  className="h-[22px] pl-7 pr-2 flex items-center gap-2 text-[12px] font-mono text-[var(--vscode-fg-subtle)] hover:bg-[var(--vscode-bg-hover)] hover:text-[var(--vscode-fg-active)] cursor-pointer"
                >
                  <span className="text-[11px] text-[var(--vscode-fg-muted)] w-[30px] text-right flex-shrink-0">
                    {m.line}
                  </span>
                  <span className="truncate">{m.text.trim()}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

