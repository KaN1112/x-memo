'use client';
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { db } from '@/lib/db';

export function ImageViewer({
  ids,
  urls,
  initial = 0,
  onClose,
}: {
  ids?: string[];
  urls?: string[];
  initial?: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(initial);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [src, setSrc] = useState('');
  const media = useLiveQuery(
    () => (ids?.[index] ? db.media.get(ids[index]) : undefined),
    [ids?.[index]],
  );
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const lastTap = useRef(0);
  const pinch = useRef(0);
  const count = ids?.length ?? urls?.length ?? 0;
  useEffect(() => {
    if (urls) {
      setSrc(urls[index] ?? '');
      return;
    }
    if (!media) return;
    const url = URL.createObjectURL(media.blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [media, urls, index]);
  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [index]);
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowLeft') setIndex((value) => Math.max(0, value - 1));
      if (event.key === 'ArrowRight') setIndex((value) => Math.min(count - 1, value + 1));
    };
    document.addEventListener('keydown', keys);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', keys);
    };
  }, [count, onClose]);
  return (
    <div
      className="image-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="画像を拡大表示"
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button className="viewer-close" onClick={onClose} aria-label="閉じる">
        <X />
      </button>
      <div className="viewer-counter">
        {index + 1} / {count}
      </div>
      {index > 0 && (
        <button className="viewer-prev" aria-label="前の画像" onClick={() => setIndex(index - 1)}>
          <ChevronLeft />
        </button>
      )}
      <div
        className="viewer-stage"
        onPointerDown={(event) => {
          pointer.current = { x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (pointer.current && zoom > 1) {
            const dx = event.clientX - pointer.current.x;
            const dy = event.clientY - pointer.current.y;
            setOffset((value) => ({ x: value.x + dx, y: value.y + dy }));
            pointer.current = { x: event.clientX, y: event.clientY };
          }
        }}
        onPointerUp={(event) => {
          if (pointer.current && zoom === 1) {
            const dx = event.clientX - pointer.current.x;
            if (dx > 60) setIndex((value) => Math.max(0, value - 1));
            if (dx < -60) setIndex((value) => Math.min(count - 1, value + 1));
          }
          pointer.current = null;
        }}
        onDoubleClick={() => {
          setZoom(zoom > 1 ? 1 : 2);
          setOffset({ x: 0, y: 0 });
        }}
        onTouchStart={(event) => {
          if (event.touches.length === 2)
            pinch.current = Math.hypot(
              event.touches[0].clientX - event.touches[1].clientX,
              event.touches[0].clientY - event.touches[1].clientY,
            );
        }}
        onTouchMove={(event) => {
          if (event.touches.length === 2 && pinch.current) {
            const distance = Math.hypot(
              event.touches[0].clientX - event.touches[1].clientX,
              event.touches[0].clientY - event.touches[1].clientY,
            );
            setZoom((value) => Math.max(1, Math.min(5, (value * distance) / pinch.current)));
            pinch.current = distance;
          }
        }}
        onTouchEnd={(event) => {
          pinch.current = 0;
          if (event.touches.length === 0) {
            const time = Date.now();
            if (time - lastTap.current < 300) {
              setZoom((value) => (value > 1 ? 1 : 2));
              setOffset({ x: 0, y: 0 });
            }
            lastTap.current = time;
          }
        }}
      >
        {src && (
          <img
            src={src}
            alt={media?.name ?? '拡大画像'}
            draggable={false}
            style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}
          />
        )}
      </div>
      {index < count - 1 && (
        <button className="viewer-next" aria-label="次の画像" onClick={() => setIndex(index + 1)}>
          <ChevronRight />
        </button>
      )}
    </div>
  );
}
