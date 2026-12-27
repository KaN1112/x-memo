'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { type AppPrefs, defaultPrefs, metrics } from './model';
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
      version: 2,
      migrate: (persisted) => {
        const state = persisted as UIState;
        const rules = state.prefs?.customRules;
        if (rules)
          for (const metric of metrics) {
            const rule = rules[metric];
            rule.minInterval *= 60;
            rule.maxInterval *= 60;
            rule.duration *= 60;
            rule.delay *= 60;
          }
        return state;
      },
    },
  ),
);
