import { useEffect, useRef, useState, useCallback } from 'react';
import {
  HubConnectionBuilder,
  HubConnection,
  HubConnectionState,
  LogLevel,
} from '@microsoft/signalr';
import { SAMPLE, SESSION } from '../lib/demo';

/** `local` is the browser copy: its tabs tell each other what changed, but there is no server. */
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'local';

// In dev, use the Vite proxy (relative URL) to avoid CORS issues.
// In production, use the full API URL.
const HUB_URL = import.meta.env.DEV
  ? '/hubs/inventory'
  : `${import.meta.env.VITE_API_URL || 'http://localhost:7001'}/hubs/inventory`;

export interface UseSignalROptions {
  /** Auto-connect on mount (default: true) */
  autoConnect?: boolean;
}

export interface UseSignalRReturn {
  status: ConnectionStatus;
  /** Subscribe to a hub event. Returns an unsubscribe function. */
  on: (event: string, handler: Handler) => () => void;
}

type Handler = (...args: unknown[]) => void;

export function useSignalR(options: UseSignalROptions = {}): UseSignalRReturn {
  const { autoConnect = true } = options;
  const [status, setStatus] = useState<ConnectionStatus>(!autoConnect ? 'disconnected' : SAMPLE ? 'local' : 'connecting');
  const connectionRef = useRef<HubConnection | null>(null);
  const mountedRef = useRef(true);
  // Kept outside the connection: pages subscribe before it exists, and it is rebuilt after sign-in.
  const subscriptionsRef = useRef(new Set<{ event: string; handler: Handler }>());

  useEffect(() => {
    mountedRef.current = true;
    if (!autoConnect) return;
    if (SAMPLE) {
      let stop: (() => void) | undefined;
      let left = false;
      void import('../sample/adapter').then(({ onSampleEvent }) => {
        if (left) return;
        stop = onSampleEvent((event) => subscriptionsRef.current.forEach((s) => { if (s.event === event) s.handler(); }));
      });
      return () => { left = true; mountedRef.current = false; stop?.(); };
    }

    const conn = new HubConnectionBuilder()
      .withUrl(HUB_URL, {
        accessTokenFactory: () => localStorage.getItem(SESSION.token) || '',
      })
      .withAutomaticReconnect([0, 2000, 5000, 10000, 30000])
      .configureLogging(LogLevel.Warning)
      .build();

    connectionRef.current = conn;
    subscriptionsRef.current.forEach(({ event, handler }) => conn.on(event, handler));

    conn.onreconnecting(() => {
      if (mountedRef.current) setStatus('reconnecting');
    });

    conn.onreconnected(() => {
      if (mountedRef.current) setStatus('connected');
    });

    conn.onclose(() => {
      if (mountedRef.current) setStatus('disconnected');
    });

    const start = () => {
      if (conn.state !== HubConnectionState.Disconnected) return;
      setStatus('connecting');
      conn.start()
        .then(() => {
          if (mountedRef.current) setStatus('connected');
        })
        .catch((err) => {
          console.warn('SignalR connection failed:', err);
          if (mountedRef.current) setStatus('disconnected');
        });
    };
    start();
    window.addEventListener('login-renewed', start); // It may have been refused for the expired token.

    return () => {
      window.removeEventListener('login-renewed', start);
      mountedRef.current = false;
      if (conn.state !== HubConnectionState.Disconnected) {
        conn.stop();
      }
      connectionRef.current = null;
    };
  }, [autoConnect]);

  const on = useCallback(
    (event: string, handler: Handler): (() => void) => {
      const subscription = { event, handler };
      subscriptionsRef.current.add(subscription);
      connectionRef.current?.on(event, handler);
      return () => {
        subscriptionsRef.current.delete(subscription);
        connectionRef.current?.off(event, handler);
      };
    },
    [],
  );

  return {
    status,
    on,
  };
}
