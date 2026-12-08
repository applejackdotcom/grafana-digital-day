import { useEffect, useRef, useState } from 'react';

export interface LiveNow {
  app?: string;
  title?: string;
  since?: string;
  source?: string;
}

export interface LiveState {
  status: 'off' | 'connecting' | 'live' | 'error';
  now?: LiveNow;
  lastMessage?: number;
}

/**
 * Connects the panel straight to the Digital Day API's WebSocket (`/live`).
 * - `now` messages show what is in front right now (from ActivityWatch).
 * - `reload` messages mean events.csv changed: `onReload` re-runs the dashboard queries.
 * Reconnects with backoff when the server restarts.
 */
export function useLiveFeed(url: string, enabled: boolean, onReload: () => void): LiveState {
  const [state, setState] = useState<LiveState>({ status: 'connecting' });
  const reloadRef = useRef(onReload);

  useEffect(() => {
    reloadRef.current = onReload;
  }, [onReload]);

  useEffect(() => {
    if (!enabled || !url) {
      return;
    }
    let ws: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let closed = false;

    const connect = () => {
      setState((s) => ({ ...s, status: 'connecting' }));
      try {
        ws = new WebSocket(url);
      } catch {
        setState({ status: 'error' });
        return;
      }
      ws.onopen = () => {
        attempts = 0;
        setState((s) => ({ ...s, status: 'live' }));
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === 'reload') {
            reloadRef.current();
          } else if (msg.type === 'now') {
            setState({ status: 'live', now: msg.current ?? undefined, lastMessage: Date.now() });
          }
        } catch {
          // ignore malformed frames
        }
      };
      ws.onclose = () => {
        if (closed) {
          return;
        }
        setState((s) => ({ ...s, status: 'error' }));
        attempts++;
        retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempts));
      };
    };
    connect();
    return () => {
      closed = true;
      if (retry) {
        clearTimeout(retry);
      }
      ws?.close();
    };
  }, [url, enabled]);

  return enabled && url ? state : { status: 'off' };
}
