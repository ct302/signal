import { useState, useEffect, useCallback, useRef } from 'react';
import { HistoryItem } from '../types';
import { STORAGE_KEYS, MAX_HISTORY_ITEMS } from '../constants';

export const useHistory = () => {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // Saves happen long after the search that triggered them (once background
  // enrichment finishes), so the caller's copy of `history` may be out of date.
  // Always build on the latest list, or overlapping searches drop each other.
  const historyRef = useRef<HistoryItem[]>([]);
  const updateHistory = useCallback((items: HistoryItem[]) => {
    historyRef.current = items;
    setHistory(items);
  }, []);

  // Load history from localStorage on mount
  useEffect(() => {
    const savedHistory = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (savedHistory) {
      try {
        updateHistory(JSON.parse(savedHistory));
      } catch (e) {
        console.error("Failed to load history", e);
      }
    }
  }, [updateHistory]);

  const saveToHistory = useCallback((data: any, topicName: string, domain: string): number => {
    const newEntry: HistoryItem = {
      id: Date.now(),
      topic: topicName,
      domain,
      data,
      timestamp: new Date().toISOString()
    };
    updateHistory([newEntry, ...historyRef.current].slice(0, MAX_HISTORY_ITEMS)); // React state update (instant)
    // Defer expensive localStorage write to avoid blocking the main thread
    // Reads the ref when it runs, so it can't write back an entry deleted meanwhile
    const persist = () => localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(historyRef.current));
    if ('requestIdleCallback' in window) {
      (window as any).requestIdleCallback(persist, { timeout: 3000 });
    } else {
      setTimeout(persist, 0);
    }
    return newEntry.id;
  }, [updateHistory]);

  // Adds a part of the lesson that finished after the entry was saved.
  // Does nothing if the entry has been deleted since.
  const addToHistoryItem = useCallback((id: number, extra: object) => {
    if (!historyRef.current.some(item => item.id === id)) return;
    updateHistory(historyRef.current.map(item =>
      item.id === id ? { ...item, data: { ...item.data, ...extra } } : item
    ));
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(historyRef.current));
  }, [updateHistory]);

  const deleteHistoryItem = useCallback((e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    const updated = historyRef.current.filter(h => h.id !== id);
    updateHistory(updated);
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(updated));
  }, [updateHistory]);

  const clearHistory = useCallback(() => {
    updateHistory([]);
    localStorage.removeItem(STORAGE_KEYS.HISTORY);
  }, [updateHistory]);

  return {
    history,
    showHistory,
    setShowHistory,
    saveToHistory,
    addToHistoryItem,
    deleteHistoryItem,
    clearHistory
  };
};
