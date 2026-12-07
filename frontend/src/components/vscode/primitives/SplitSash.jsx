import React, { useRef, useState } from 'react';

/**
 * VS Code-authentic 4px draggable split sash.
 * Highlights with #0078D4 on hover or active drag without shifting layout.
 */
export default function SplitSash({
  orientation = 'vertical', // 'vertical' (left/right resize) | 'horizontal' (top/bottom resize)
  onDragDelta,
  className = '',
}) {
  const [dragging, setDragging] = useState(false);
  const lastPosRef = useRef(0);

  function handlePointerDown(e) {
    e.preventDefault();
    setDragging(true);
    lastPosRef.current = orientation === 'vertical' ? e.clientX : e.clientY;

    const handleMove = (ev) => {
      const current = orientation === 'vertical' ? ev.clientX : ev.clientY;
      const delta = current - lastPosRef.current;
      lastPosRef.current = current;
      if (delta !== 0) {
        onDragDelta?.(delta);
      }
    };

    const handleUp = () => {
      setDragging(false);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  }

  const isVert = orientation === 'vertical';

  return (
    <div
      onPointerDown={handlePointerDown}
      role="separator"
      aria-orientation={orientation}
      className={`relative flex-shrink-0 z-20 group ${
        isVert ? 'w-[1px] cursor-col-resize' : 'h-[1px] cursor-row-resize'
      } bg-[var(--vscode-border)] ${className}`}
    >
      <div
        className={`absolute transition-colors duration-100 ${
          isVert
            ? 'inset-y-0 -left-[2px] w-[4px]'
            : 'inset-x-0 -top-[2px] h-[4px]'
        } ${
          dragging
            ? 'bg-[var(--vscode-accent)]'
            : 'bg-transparent group-hover:bg-[var(--vscode-accent)]'
        }`}
      />
    </div>
  );
}

