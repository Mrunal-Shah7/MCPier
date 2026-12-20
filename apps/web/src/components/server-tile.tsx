// A server's logo (Sprint 7): the icon the gateway cached and serves, or a neutral letter tile
// (colour on screen means status, so letter tiles carry none).
// The image comes from the icon route (img-src 'self'), with `?v=<etag>` to bust the cache. A
// broken image falls back to the tile once, so there is no error loop.
import { useState } from 'react';
import { API_PATHS, type ServerIconInfo } from '@mcpier/shared';
import { cn } from '@/lib/utils';

// Icon padding in pixels: a percentage padding is measured against the containing block (a table
// cell, a card), not the image, and blew the tile up to a blank square (TR-049).
const ICON_PADDING = { sm: 'p-[4px]', md: 'p-[6px]', lg: 'p-[8px]' } as const;

const SIZES = {
  sm: 'size-[27px] rounded-lg text-[11px]',
  md: 'size-[35px] rounded-[10px] text-[13px]',
  lg: 'size-12 rounded-[13px] text-lg',
} as const;

export function iconUrl(name: string, icon: ServerIconInfo, theme: 'light' | 'dark'): string {
  const params = new URLSearchParams();
  if (icon.themes?.includes(theme)) params.set('theme', theme);
  if (icon.etag) params.set('v', icon.etag);
  const query = params.toString();
  return `${API_PATHS.serverIcon(name)}${query ? `?${query}` : ''}`;
}

export function ServerTile({
  name,
  icon,
  size = 'md',
  className,
}: {
  name: string;
  icon?: ServerIconInfo | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  // The icon always sits on a white plate, so it is always the light-background variant: the dark
  // one is drawn for a dark background and vanished white on white (TR-049).
  const src = icon?.available ? iconUrl(name, icon, 'light') : undefined;
  // Remember which URL failed, so a new etag (a new icon) is tried again.
  const [failed, setFailed] = useState<string | undefined>();
  if (src && failed !== src) {
    return (
      <img
        src={src}
        alt=""
        data-tile="icon"
        className={cn(
          'shrink-0 border border-[#1619321a] bg-white object-contain shadow-control',
          SIZES[size],
          ICON_PADDING[size],
          className,
        )}
        onError={() => setFailed(src)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-tile="letter"
      className={cn(
        'bg-card text-foreground border-line-2 shadow-control grid shrink-0 place-items-center border font-semibold uppercase select-none',
        SIZES[size],
        className,
      )}
    >
      {name.charAt(0)}
    </span>
  );
}
