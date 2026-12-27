// The system MCPier runs on, which the browser cannot tell: a dashboard may be open on another one.
import { useQueryClient } from '@tanstack/react-query';
import { SYSTEM_WORDS, type StatusResponse, type System } from '@mcpier/shared';
import { queryKeys } from './queries';

/** From the status, which every page has loaded by the time it shows. */
export function useSystem(): System {
  return useQueryClient().getQueryData<StatusResponse>(queryKeys.status)?.system ?? 'windows';
}

/** The words that differ between the systems. */
export const useWords = () => SYSTEM_WORDS[useSystem()];
