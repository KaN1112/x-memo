'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { type AppPrefs, defaultPrefs, metrics } from './model';
import { parseMode } from './modes';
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
    {
      name: 'xmemo-ui',
      version: 3,
      migrate: (persisted, version) => {
        const state = persisted as UIState;
        const rules = state.prefs?.customRules;
        if (rules && version < 2)
          for (const metric of metrics) {
            const rule = rules[metric];
            rule.minInterval *= 60;
            rule.maxInterval *= 60;
            rule.duration *= 60;
            rule.delay *= 60;
          }
        if (state.prefs?.simMode) state.prefs.simMode = parseMode(state.prefs.simMode);
        return state;
      },
    },
  ),
);
