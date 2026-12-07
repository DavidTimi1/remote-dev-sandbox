import React from 'react';
import QuickModal from '../vscode/primitives/QuickModal';

interface LogsModalProps {
  open: boolean;
  onClose: () => void;
  logsContent: string;
  onLoadLogs: (action: string) => void;
  onClearLogs: () => void;
}

export default function LogsModal({
  open,
  onClose,
  logsContent,
  onLoadLogs,
  onClearLogs,
}: LogsModalProps) {
  return (
    <QuickModal
      open={open}
      onClose={onClose}
      title="Audit & Error Logs"
      icon="codicon-output"
      widthClass="max-w-[680px]"
      footer={
        <div className="w-full flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onLoadLogs('tail')}
            className="h-[26px] px-2.5 rounded-[2px] bg-[#313131] hover:bg-[#3c3c3c] text-[12px] cursor-pointer"
          >
            Tail Recent
          </button>
          <button
            type="button"
            onClick={() => onLoadLogs('all')}
            className="h-[26px] px-2.5 rounded-[2px] bg-[#313131] hover:bg-[#3c3c3c] text-[12px] cursor-pointer"
          >
            View All
          </button>
          <button
            type="button"
            onClick={onClearLogs}
            className="h-[26px] px-2.5 rounded-[2px] bg-[#5a1d1d] hover:bg-[#702424] text-white text-[12px] cursor-pointer"
          >
            Clear Logs
          </button>
        </div>
      }
    >
      <div className="p-3 font-mono text-[12px] bg-[var(--vscode-bg-editor)] max-h-[52vh] overflow-auto">
        <pre className="m-0 whitespace-pre-wrap break-words">{logsContent}</pre>
      </div>
    </QuickModal>
  );
}

