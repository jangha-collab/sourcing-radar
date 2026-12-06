"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** 브라우저 localStorage에 저장되는 상태. 접근이 막혀도 화면은 동작한다(저장만 안 됨). 서버 렌더와 맞추려고 마운트 후에 불러온다. */
export function useLocalState<T>(key: string, init: () => T, merge?: (saved: unknown, fresh: T) => T) {
  const [value, setValue] = useState<T>(init);
  const [ready, setReady] = useState(false);
  const mergeRef = useRef(merge);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const saved = JSON.parse(raw);
        setValue(mergeRef.current ? mergeRef.current(saved, init()) : (saved as T));
      }
    } catch {
      /* 저장값이 없거나 깨져도 기본값으로 시작 */
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 용량 초과·차단: 무시 */
    }
  }, [key, value, ready]);

  const update = useCallback((fn: (v: T) => T) => setValue((v) => fn(v)), []);
  return [value, setValue, update, ready] as const;
}
