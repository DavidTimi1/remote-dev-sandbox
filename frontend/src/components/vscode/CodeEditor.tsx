import React, { useEffect, useRef } from 'react';
import Editor, { DiffEditor, type Monaco } from '@monaco-editor/react';
import { getMonacoLanguage } from '../../utils/treeBuilder';
import type { CursorPosition, EditorTab } from '../../types/ide';

let themeDefined = false;

function defineDarkModernTheme(monaco: Monaco) {
  if (themeDefined) return;
  monaco.editor.defineTheme('vscode-dark-modern', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#1F1F1F',
      'editor.foreground': '#CCCCCC',
      'editorLineNumber.foreground': '#6E7681',
      'editorLineNumber.activeForeground': '#CCCCCC',
      'editor.lineHighlightBackground': '#282828',
      'editor.selectionBackground': '#264F78',
      'editorCursor.foreground': '#AEAFAD',
      'editorGutter.background': '#1F1F1F',
      'editorIndentGuide.background1': '#404040',
      'editorIndentGuide.activeBackground1': '#707070',
      'scrollbarSlider.background': '#79797955',
      'scrollbarSlider.hoverBackground': '#79797988',
      'minimap.background': '#1F1F1F',
    },
  });
  themeDefined = true;
}

interface CodeEditorProps {
  tab: EditorTab | null;
  onChange: (value: string) => void;
  onSave: (tabId: string) => void;
  onCursorChange: (pos: CursorPosition) => void;
  revealLine?: number | null;
}

export default function CodeEditor({
  tab,
  onChange,
  onSave,
  onCursorChange,
  revealLine,
}: CodeEditorProps) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editorRef = useRef<any>(null);

  useEffect(() => {
    if (editorRef.current && revealLine && !tab?.isDiff) {
      editorRef.current.revealLineInCenter(revealLine);
      editorRef.current.setPosition({ lineNumber: revealLine, column: 1 });
      editorRef.current.focus();
    }
  }, [revealLine, tab?.id, tab?.isDiff]);

  if (!tab) return null;

  const language = getMonacoLanguage(tab.path);

  if (tab.isDiff) {
    return (
      <div className="flex-1 w-full h-full overflow-hidden bg-[var(--vscode-bg-editor)]">
        <DiffEditor
          height="100%"
          language={language}
          original={tab.originalContent || ''}
          modified={tab.content || ''}
          theme="vscode-dark-modern"
          beforeMount={defineDarkModernTheme}
          options={{
            readOnly: true,
            renderSideBySide: true,
            fontSize: 14,
            lineHeight: 20,
            fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 w-full h-full overflow-hidden bg-[var(--vscode-bg-editor)]">
      <Editor
        height="100%"
        path={tab.path}
        language={language}
        value={tab.content}
        theme="vscode-dark-modern"
        beforeMount={defineDarkModernTheme}
        onChange={(val) => onChange(val ?? '')}
        onMount={(editor, monaco) => {
          editorRef.current = editor;
          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
            onSave(tab.id);
          });
          editor.onDidChangeCursorPosition((e) => {
            onCursorChange({
              line: e.position.lineNumber,
              column: e.position.column,
            });
          });
          if (revealLine) {
            editor.revealLineInCenter(revealLine);
            editor.setPosition({ lineNumber: revealLine, column: 1 });
          }
        }}
        options={{
          fontSize: 14,
          lineHeight: 20,
          fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
          fontLigatures: true,
          tabSize: 2,
          minimap: { enabled: true, scale: 1 },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          cursorBlinking: 'smooth',
          bracketPairColorization: { enabled: true },
          guides: { indentation: true, bracketPairs: true },
          renderWhitespace: 'selection',
          automaticLayout: true,
          padding: { top: 6, bottom: 12 },
        }}
      />
    </div>
  );
}

