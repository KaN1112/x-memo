'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { type AppPrefs, defaultPrefs } from './model';
type UIState = {
  activeId: string;
  prefs: AppPrefs;
  setActiveId: (id: string) => void;
  setPrefs: (patch: Partial<AppPrefs>) => void;
};
export const useUI = create<UIState>()(
  persist(
    (set) => ({
      activeId: '',
      prefs: defaultPrefs,
      setActiveId: (activeId) => set({ activeId }),
      setPrefs: (patch) => set((state) => ({ prefs: { ...state.prefs, ...patch } })),
    }),
    { name: 'xmemo-ui' },
  ),
);
