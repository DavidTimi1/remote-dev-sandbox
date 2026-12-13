import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { createAuthenticatedWsUrl } from '../../api';

/**
 * Authentic VS Code Integrated Terminal powered by xterm.js + WebSocket Linux PTY (/ws/pty).
 * Automatically resizes on panel drag and supports reconnect.
 */
export default function TerminalPane({ sessionName, height }) {
  const containerRef = useRef(null);
  const termRef = useRef(null);
  const fitRef = useRef(null);
  const wsRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [reconnectTick, setReconnectTick] = useState(0);

  useEffect(() => {
    if (!containerRef.current) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.35,
      theme: {
        background: '#181818',
        foreground: '#CCCCCC',
        cursor: '#AEAFAD',
        selectionBackground: '#264F78',
        black: '#000000',
        red: '#CD3131',
        green: '#0DBC79',
        yellow: '#E5E510',
        blue: '#2472C8',
        magenta: '#BC3FBC',
        cyan: '#11A8CD',
        white: '#E5E5E5',
        brightBlack: '#666666',
        brightRed: '#F14C4C',
        brightGreen: '#23D18B',
        brightYellow: '#F5F543',
        brightBlue: '#3B8EEA',
        brightMagenta: '#D670D6',
        brightCyan: '#29B8DB',
        brightWhite: '#FFFFFF',
      },
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current);
    setTimeout(() => {
      try {
        fitAddon.fit();
      } catch {
        // ignore layout race
      }
    }, 50);

    termRef.current = term;
    fitRef.current = fitAddon;

    let cancelled = false;
    let ws = null;

    const dataDisposable = term.onData((data) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data }));
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'resize',
              rows: term.rows,
              cols: term.cols,
            })
          );
        }
      } catch {
        // ignore
      }
    });
    resizeObserver.observe(containerRef.current);

    (async () => {
      const wsUrl = await createAuthenticatedWsUrl('/ws/pty');
      if (cancelled || !wsUrl) {
        if (!cancelled) {
          setConnected(false);
          term.writeln('\x1b[31m[Failed to obtain PTY WebSocket ticket — check auth]\x1b[0m');
        }
        return;
      }

      ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        try {
          fitAddon.fit();
          ws.send(
            JSON.stringify({
              type: 'resize',
              rows: term.rows,
              cols: term.cols,
            })
          );
        } catch {
          // ignore
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'output' && msg.data) {
            term.write(msg.data);
          }
        } catch {
          term.write(event.data);
        }
      };

      ws.onclose = () => {
        setConnected(false);
        term.writeln('\r\n\x1b[90m[PTY disconnected — click Reconnect in terminal bar]\x1b[0m');
      };

      ws.onerror = () => {
        setConnected(false);
      };
    })();

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
      dataDisposable.dispose();
      try {
        ws?.close();
      } catch {
        // ignore
      }
      term.dispose();
    };
  }, [sessionName, reconnectTick]);

  // Refit whenever bottom panel height changes
  useEffect(() => {
    try {
      fitRef.current?.fit();
    } catch {
      // ignore
    }
  }, [height]);

  return (
    <div className="relative w-full h-full bg-[var(--vscode-bg-chrome)] overflow-hidden">
      <div ref={containerRef} className="w-full h-full px-2 py-1" />
      {!connected && (
        <button
          type="button"
          onClick={() => setReconnectTick((t) => t + 1)}
          className="absolute top-2 right-3 px-2 py-1 rounded-[2px] bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white text-[11px] cursor-pointer"
        >
          Reconnect PTY
        </button>
      )}
    </div>
  );
}

