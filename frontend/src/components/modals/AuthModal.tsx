import React, { useState } from 'react';
import QuickModal from '../vscode/primitives/QuickModal';

interface AuthModalProps {
  open: boolean;
  onLogin: (token: string) => void;
}

export default function AuthModal({ open, onLogin }: AuthModalProps) {
  const [token, setToken] = useState('');

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = token.trim();
    if (trimmed) onLogin(trimmed);
  }

  return (
    <QuickModal
      open={open}
      onClose={() => {}}
      title="RemoteAI IDE Sign-In"
      icon="codicon-shield"
      widthClass="max-w-[380px]"
    >
      <div className="p-4 space-y-3 text-[12px]">
        <p className="text-[var(--vscode-fg-subtle)] m-0 leading-relaxed">
          Enter your <code>DEVBOT_AUTH_TOKEN</code> to authenticate with the remote VPS server:
        </p>
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="DEVBOT_AUTH_TOKEN"
            required
            className="w-full h-[30px] px-2.5 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus:border-[var(--vscode-focus-border)] rounded-[2px] text-white font-mono outline-none"
          />
          <button
            type="submit"
            className="w-full h-[30px] bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white font-medium rounded-[2px] cursor-pointer"
          >
            Authenticate
          </button>
        </form>
      </div>
    </QuickModal>
  );
}

