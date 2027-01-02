import { useEffect, useRef, useState } from 'react';
import {
  buildTopicWSUrl,
  fetchMessages,
  fetchTopicDetails,
} from '@/api/brokerApi';
import { decodeRecord, decodeWSFrame } from '@/lib/recordCodec';
import type { DecodedRecord } from '@/lib/recordCodec';

export type TopicTransport = 'ws' | 'poll';

export type UseTopicLatestOptions = {
  intervalMs?: number;
  enabled?: boolean;
  transport?: TopicTransport;
  partition?: number;
};

type PendingWSFrame = {
  record: DecodedRecord;
  receivedAt: number;
  latencyMs: number | null;
  brokerLagMs: number | null;
};

const STALE_TIMEOUT_MS = 3000;
const NOT_FOUND_RETRY_MS = 2000;
const BACKOFF_MS = [500, 1000, 2000, 5000];

function computeLagMs(nowMs: number, tsNs: bigint): number | null {
  if (tsNs <= 0n) return null;
  return Number(BigInt(nowMs) - tsNs / 1_000_000n);
}

export function useTopicLatest(
  topic: string,
  options?: UseTopicLatestOptions,
) {
  const intervalMs = options?.intervalMs ?? 400;
  const enabled = (options?.enabled ?? true) && !!topic;
  const transport: TopicTransport = options?.transport ?? 'ws';
  const partition = options?.partition ?? 0;

  const [record, setRecord] = useState<DecodedRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [topicNotFound, setTopicNotFound] = useState(false);
  const [connected, setConnected] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [brokerLagMs, setBrokerLagMs] = useState<number | null>(null);

  const lastOffsetRef = useRef<number | null>(null);
  const lastUpdatedAtRef = useRef<number | null>(null);
  const pendingRef = useRef<PendingWSFrame | null>(null);

  useEffect(() => {
    // Reset all state when topic, partition, transport or enabled changes
    setRecord(null);
    setError(null);
    setIsStale(false);
    setLastUpdatedAt(null);
    setTopicNotFound(false);
    setConnected(false);
    setLatencyMs(null);
    setBrokerLagMs(null);

    lastOffsetRef.current = null;
    lastUpdatedAtRef.current = null;
    pendingRef.current = null;

    if (!enabled) return;

    let cancelled = false;

    if (transport === 'poll') {
      async function poll() {
        if (lastOffsetRef.current === null) {
          try {
            const details = await fetchTopicDetails(topic);
            if (cancelled) return;
            setTopicNotFound(false);
            const hwm = details.partitions[partition]?.highWatermark ?? -1;
            if (hwm < 0) return;
            lastOffsetRef.current = Math.max(0, hwm - 1);
          } catch (e) {
            if (!cancelled) {
              const msg = String(e);
              setConnected(false);
              if (msg.includes('404')) {
                setTopicNotFound(true);
                setError(null);
              } else {
                setError(msg);
              }
            }
          }
          return;
        }

        try {
          const msgs = await fetchMessages(topic, {
            partition,
            offset: lastOffsetRef.current,
            limit: 1,
          });
          if (cancelled) return;

          if (msgs.length === 0) {
            if (
              lastUpdatedAtRef.current !== null &&
              Date.now() - lastUpdatedAtRef.current > 2 * intervalMs
            ) {
              setIsStale(true);
            }
            return;
          }

          const msg = msgs[msgs.length - 1];
          const decoded = decodeRecord(msg.value);
          lastOffsetRef.current = msg.offset + 1;
          const now = Date.now();
          lastUpdatedAtRef.current = now;
          setRecord(decoded);
          setLastUpdatedAt(now);
          setLatencyMs(computeLagMs(now, decoded.timestampNs));
          setBrokerLagMs(null);
          setConnected(true);
          setIsStale(false);
          setError(null);
        } catch (e) {
          if (!cancelled) {
            setConnected(false);
            setError(String(e));
          }
        }
      }

      const id = setInterval(poll, intervalMs);
      poll();

      return () => {
        cancelled = true;
        clearInterval(id);
      };
    }

    // WebSocket binary streaming mode
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let staleTimer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;
    let backoffAttempt = 0;

    function clearReconnectTimer() {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    }

    function scheduleReconnect(delayMs: number) {
      clearReconnectTimer();
      if (cancelled) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void connect();
      }, delayMs);
    }

    function resetStaleTimer() {
      if (staleTimer !== null) {
        clearTimeout(staleTimer);
      }
      staleTimer = setTimeout(() => {
        staleTimer = null;
        if (!cancelled) setIsStale(true);
      }, STALE_TIMEOUT_MS);
    }

    function closeSocket() {
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
        ws = null;
      }
    }

    async function connect() {
      if (cancelled) return;

      let startOffset: string | number = 'latest';
      try {
        const details = await fetchTopicDetails(topic);
        if (cancelled) return;
        setTopicNotFound(false);
        const hwm = details.partitions[partition]?.highWatermark;
        if (typeof hwm === 'number' && hwm >= 0) {
          startOffset = hwm;
        }
      } catch (e) {
        if (cancelled) return;
        const msg = String(e);
        setConnected(false);
        if (msg.includes('404')) {
          setTopicNotFound(true);
          setError(null);
          scheduleReconnect(NOT_FOUND_RETRY_MS);
        } else {
          setError(msg);
          const delay = BACKOFF_MS[Math.min(backoffAttempt++, BACKOFF_MS.length - 1)];
          scheduleReconnect(delay);
        }
        return;
      }

      if (cancelled) return;

      closeSocket();
      const socket = new WebSocket(
        buildTopicWSUrl(topic, partition, {
          mode: 'live',
          offset: startOffset,
        }),
      );
      socket.binaryType = 'arraybuffer';
      ws = socket;

      socket.onopen = () => {
        if (cancelled || ws !== socket) return;
        backoffAttempt = 0;
        setConnected(true);
        setError(null);
      };

      socket.onmessage = (ev: MessageEvent) => {
        if (cancelled || ws !== socket) return;
        if (!(ev.data instanceof ArrayBuffer)) return;

        try {
          const frame = decodeWSFrame(ev.data);
          const recvMs = Date.now();
          pendingRef.current = {
            record: frame.record,
            receivedAt: recvMs,
            latencyMs: computeLagMs(recvMs, frame.record.timestampNs),
            brokerLagMs: computeLagMs(recvMs, frame.brokerTimestampNs),
          };
          resetStaleTimer();
          if (rafId === null) {
            rafId = requestAnimationFrame(() => {
              rafId = null;
              if (cancelled || !pendingRef.current) return;
              const next = pendingRef.current;
              pendingRef.current = null;
              lastUpdatedAtRef.current = next.receivedAt;
              setRecord(next.record);
              setLastUpdatedAt(next.receivedAt);
              setLatencyMs(next.latencyMs);
              setBrokerLagMs(next.brokerLagMs);
              setIsStale(false);
              setError(null);
            });
          }
        } catch (e) {
          if (!cancelled) setError(String(e));
        }
      };

      socket.onerror = () => {
        if (cancelled || ws !== socket) return;
        setConnected(false);
      };

      socket.onclose = () => {
        if (cancelled || ws !== socket) return;
        ws = null;
        setConnected(false);
        const delay = BACKOFF_MS[Math.min(backoffAttempt++, BACKOFF_MS.length - 1)];
        scheduleReconnect(delay);
      };
    }

    void connect();

    return () => {
      cancelled = true;
      clearReconnectTimer();
      if (staleTimer !== null) {
        clearTimeout(staleTimer);
        staleTimer = null;
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      pendingRef.current = null;
      closeSocket();
    };
  }, [topic, enabled, intervalMs, transport, partition]);

  return {
    record,
    error,
    isStale,
    lastUpdatedAt,
    topicNotFound,
    transport,
    connected,
    latencyMs,
    brokerLagMs,
  };
}
