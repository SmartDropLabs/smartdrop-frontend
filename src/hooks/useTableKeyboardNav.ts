"use client";

import { useCallback, useRef, useEffect, useState } from "react";

/**
 * Keyboard navigation hook for data tables.
 *
 * Supports arrow key navigation between table cells, Home/End for
 * row start/end, Ctrl+Home/Ctrl+End for the first/last row, and
 * PageUp/PageDown for multi-row scrolling.
 *
 * Cell selection:
 *   Space          — toggle selection of the focused cell
 *   Shift+Arrow    — extend/shrink the selection range
 *   Ctrl+A         — select all cells
 *   Escape         — clear selection
 */
export function useTableKeyboardNav(rowCount: number, colCount: number) {
  const [activeCell, setActiveCell] = useState({ row: 0, col: 0 });
  // selectedCells stores "row,col" keys
  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
  // anchor for shift-selection range
  const selectionAnchor = useRef<{ row: number; col: number } | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  const cellKey = (row: number, col: number) => `${row},${col}`;

  const focusCell = useCallback(
    (row: number, col: number) => {
      const clampedRow = Math.max(0, Math.min(row, rowCount - 1));
      const clampedCol = Math.max(0, Math.min(col, colCount - 1));
      setActiveCell({ row: clampedRow, col: clampedCol });

      const cell = tableRef.current?.querySelector(
        `[data-row="${clampedRow}"][data-col="${clampedCol}"]`
      ) as HTMLElement | null;
      cell?.focus();
    },
    [rowCount, colCount]
  );

  /** Toggle selection of a single cell, without moving focus. */
  const toggleCellSelection = useCallback((row: number, col: number) => {
    setSelectedCells((prev) => {
      const next = new Set(prev);
      const key = cellKey(row, col);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    selectionAnchor.current = { row, col };
  }, []);

  /** Select all cells in the rectangular range defined by anchor → target. */
  const extendSelection = useCallback((toRow: number, toCol: number) => {
    const anchor = selectionAnchor.current ?? { row: 0, col: 0 };
    const minRow = Math.min(anchor.row, toRow);
    const maxRow = Math.max(anchor.row, toRow);
    const minCol = Math.min(anchor.col, toCol);
    const maxCol = Math.max(anchor.col, toCol);
    const next = new Set<string>();
    for (let r = minRow; r <= maxRow; r++)
      for (let c = minCol; c <= maxCol; c++) next.add(cellKey(r, c));
    setSelectedCells(next);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedCells(new Set());
    selectionAnchor.current = null;
  }, []);

  const selectAll = useCallback(() => {
    const next = new Set<string>();
    for (let r = 0; r < rowCount; r++)
      for (let c = 0; c < colCount; c++) next.add(cellKey(r, c));
    setSelectedCells(next);
    selectionAnchor.current = { row: 0, col: 0 };
  }, [rowCount, colCount]);

  const isSelected = useCallback(
    (row: number, col: number) => selectedCells.has(cellKey(row, col)),
    [selectedCells]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTableElement>) => {
      const { row, col } = activeCell;

      switch (e.key) {
        case "ArrowUp":
          e.preventDefault();
          if (e.shiftKey) {
            const newRow = Math.max(0, row - 1);
            extendSelection(newRow, col);
            focusCell(newRow, col);
          } else {
            focusCell(Math.max(0, row - 1), col);
          }
          break;
        case "ArrowDown":
          e.preventDefault();
          if (e.shiftKey) {
            const newRow = Math.min(rowCount - 1, row + 1);
            extendSelection(newRow, col);
            focusCell(newRow, col);
          } else {
            focusCell(row + 1, col);
          }
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (e.shiftKey) {
            const newCol = Math.max(0, col - 1);
            extendSelection(row, newCol);
            focusCell(row, newCol);
          } else {
            focusCell(row, col - 1);
          }
          break;
        case "ArrowRight":
          e.preventDefault();
          if (e.shiftKey) {
            const newCol = Math.min(colCount - 1, col + 1);
            extendSelection(row, newCol);
            focusCell(row, newCol);
          } else {
            focusCell(row, col + 1);
          }
          break;
        // WAI-ARIA grid pattern (#766): Home/End move within the row;
        // Ctrl+Home/Ctrl+End (Cmd on macOS) jump to the first/last row.
        case "Home":
          e.preventDefault();
          if (e.ctrlKey || e.metaKey) focusCell(0, 0);
          else focusCell(row, 0);
          break;
        case "End":
          e.preventDefault();
          if (e.ctrlKey || e.metaKey) focusCell(rowCount - 1, colCount - 1);
          else focusCell(row, colCount - 1);
          break;
        case "PageUp":
          e.preventDefault();
          focusCell(row - 5, col);
          break;
        case "PageDown":
          e.preventDefault();
          focusCell(row + 5, col);
          break;
        case " ":
          e.preventDefault();
          toggleCellSelection(row, col);
          break;
        case "a":
        case "A":
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            selectAll();
          }
          break;
        case "Escape":
          e.preventDefault();
          clearSelection();
          break;
      }
    },
    [
      activeCell,
      focusCell,
      extendSelection,
      toggleCellSelection,
      selectAll,
      clearSelection,
      rowCount,
      colCount,
    ]
  );

  // Focus the first cell when the table mounts
  useEffect(() => {
    if (rowCount > 0 && colCount > 0) {
      const cell = tableRef.current?.querySelector(
        '[data-row="0"][data-col="0"]'
      ) as HTMLElement | null;
      cell?.focus();
    }
  }, [rowCount, colCount]);

  // Roving tabindex: only the active cell is in the tab sequence (tabIndex 0);
  // all others are removed from it (tabIndex -1) so Tab skips the whole grid.
  const getTabIndex = useCallback(
    (row: number, col: number) =>
      row === activeCell.row && col === activeCell.col ? 0 : -1,
    [activeCell]
  );

  return {
    tableRef,
    activeCell,
    handleKeyDown,
    focusCell,
    getTabIndex,
    selectedCells,
    isSelected,
    toggleCellSelection,
    clearSelection,
    selectAll,
  };
}
