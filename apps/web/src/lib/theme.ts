// The light/dark theme. It follows the system unless a choice is saved in MCPier's settings
// (`settings.theme`), so it survives reloads and `mcpier open` without browser storage.
// The resolved theme is written on <html data-theme>, which the stylesheet and `dark:` read.
import { useEffect, useSyncExternalStore } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DASHBOARD_API_PATHS, type SettingsUpdateResponse, type ThemeChoice } from '@mcpier/shared';
import { api } from '@/lib/api';
import { queryKeys, useSettings } from '@/lib/queries';

export type { ThemeChoice };
export type ResolvedTheme = 'light' | 'dark';

let choice: ThemeChoice = 'system';
const listeners = new Set<() => void>();

function systemTheme(): ResolvedTheme {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function resolvedTheme(): ResolvedTheme {
  return choice === 'system' ? systemTheme() : choice;
}

export function themeChoice(): ThemeChoice {
  return choice;
}

function apply(): void {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = resolvedTheme();
  for (const listener of listeners) listener();
}

/** Writes the theme on <html> and follows system changes. Called once before the app renders. */
export function initTheme(): void {
  apply();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (choice === 'system') apply();
  });
}

/** Shows a theme now (without saving it). */
export function setTheme(next: ThemeChoice): void {
  if (next === choice) return;
  choice = next;
  apply();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribe, resolvedTheme, () => 'light');
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, themeChoice, () => 'system');
}

/** Applies the saved choice whenever the settings load or change (another tab, config.json). */
export function useSavedTheme(): void {
  const saved = useSettings().data?.settings.theme;
  useEffect(() => {
    if (saved) setTheme(saved);
  }, [saved]);
}

/** Shows a theme at once and saves it in the settings. */
export function useSaveTheme(): (next: ThemeChoice) => void {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (theme: ThemeChoice) =>
      api.patch<SettingsUpdateResponse>(DASHBOARD_API_PATHS.settings, { theme }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.settings }),
  });
  return (next) => {
    setTheme(next);
    save.mutate(next);
  };
}

/** Light ↔ dark: the opposite of what is shown now. */
export function oppositeTheme(): ResolvedTheme {
  return resolvedTheme() === 'dark' ? 'light' : 'dark';
}
