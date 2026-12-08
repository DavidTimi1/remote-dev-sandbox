import React from 'react';
import QuickModal from '../vscode/primitives/QuickModal';
import type { SessionData } from '../../types/ide';

interface ModelHarnessModalProps {
  open: boolean;
  onClose: () => void;
  sessionData: SessionData | null;
  onSaveModel: (model: string) => void;
  onSaveHarness: (harness: string) => void;
}

const MODELS = [
  {
    id: 'vertex_ai/gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    desc: 'Fast response times for daily coding, fixes, and refactoring.',
  },
  {
    id: 'vertex_ai/gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    desc: 'Deep reasoning for complex multi-file architecture work.',
  },
];

const HARNESSES = [
  { id: 'aider', label: 'Aider (Default)', desc: 'Git-native pair editor with tree-sitter repo map.' },
  { id: 'claude-code', label: 'Claude Code CLI', desc: 'Autonomous CLI agent (requires `claude` installed).' },
  { id: 'gemini-cli', label: 'Gemini CLI', desc: 'Google Gemini CLI agent (requires `gemini` installed).' },
];

export default function ModelHarnessModal({
  open,
  onClose,
  sessionData,
  onSaveModel,
  onSaveHarness,
}: ModelHarnessModalProps) {
  return (
    <QuickModal
      open={open}
      onClose={onClose}
      title="AI Model & Harness Settings"
      icon="codicon-sparkle"
      widthClass="max-w-[440px]"
    >
      <div className="p-3 space-y-4 text-[12px]">
        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--vscode-fg-muted)]">
            Vertex AI Model
          </div>
          {MODELS.map((m) => {
            const active = sessionData?.model === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSaveModel(m.id)}
                className={`w-full text-left p-2.5 rounded-[4px] border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--vscode-bg-selection)] border-[var(--vscode-accent)] text-white'
                    : 'bg-[var(--vscode-bg-chrome)] border-[var(--vscode-border)] hover:bg-[var(--vscode-bg-hover)]'
                }`}
              >
                <div className="font-semibold text-white">{m.label}</div>
                <div className="text-[11px] text-[var(--vscode-fg-muted)] mt-0.5">{m.desc}</div>
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5 border-t border-[var(--vscode-border)] pt-3">
          <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--vscode-fg-muted)]">
            Agent Harness
          </div>
          {HARNESSES.map((h) => {
            const active = (sessionData?.harness || 'aider') === h.id;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => onSaveHarness(h.id)}
                className={`w-full text-left p-2 rounded-[4px] border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--vscode-bg-selection)] border-[var(--vscode-accent)] text-white'
                    : 'bg-[var(--vscode-bg-chrome)] border-[var(--vscode-border)] hover:bg-[var(--vscode-bg-hover)]'
                }`}
              >
                <div className="font-semibold text-white">{h.label}</div>
                <div className="text-[11px] text-[var(--vscode-fg-muted)]">{h.desc}</div>
              </button>
            );
          })}
        </div>
      </div>
    </QuickModal>
  );
}

