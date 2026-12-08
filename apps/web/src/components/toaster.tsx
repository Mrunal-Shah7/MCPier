// Toasts for action results, on Radix's Toast primitive (no runtime-injected styles, so the
// Content Security Policy stays strict).
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Toast } from 'radix-ui';
import { XIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

type ToastKind = 'success' | 'error' | 'info';

/** A button in the toast (Undo after a client change). */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
  action?: ToastAction;
}

interface ToastApi {
  notify: (kind: ToastKind, title: string, description?: string, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastApi>({ notify: () => {} });

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const notify = useCallback((kind: ToastKind, title: string, description?: string, action?: ToastAction) => {
    setItems((current) => [
      ...current.slice(-3),
      { id: nextId++, kind, title, ...(description ? { description } : {}), ...(action ? { action } : {}) },
    ]);
  }, []);
  const value = useMemo(() => ({ notify }), [notify]);
  const remove = (id: number) => setItems((current) => current.filter((item) => item.id !== id));

  return (
    <ToastContext.Provider value={value}>
      <Toast.Provider swipeDirection="right" duration={5000}>
        {children}
        {items.map((item) => (
          <Toast.Root
            key={item.id}
            data-slot="toast-content"
            onOpenChange={(open) => !open && remove(item.id)}
            className={cn(
              'bg-popover text-popover-foreground relative grid gap-1 rounded-xl border p-3.5 pr-8 shadow-lg',
              // Rises in, leaves sideways, follows a swipe; the stack closes the gap.
              'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=open]:slide-in-from-bottom-4',
              'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right-4',
              'data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x) data-[swipe=cancel]:motion-state data-[swipe=cancel]:translate-x-0 data-[swipe=end]:animate-out data-[swipe=end]:slide-out-to-right-full',
              item.kind === 'error' && 'border-destructive/50',
              item.kind === 'success' && 'border-tone-ok/40',
            )}
          >
            <Toast.Title className="text-sm font-medium">{item.title}</Toast.Title>
            {item.description ? (
              <Toast.Description className="text-muted-foreground text-sm whitespace-pre-line">
                {item.description}
              </Toast.Description>
            ) : null}
            {item.action ? (
              <Toast.Action
                altText={item.action.label}
                onClick={item.action.onClick}
                className="hover:bg-panel-2 justify-self-start rounded-full border px-3 py-1 text-xs font-medium"
              >
                {item.action.label}
              </Toast.Action>
            ) : null}
            <Toast.Close
              aria-label="Dismiss"
              className="text-muted-foreground hover:text-foreground absolute top-2 right-2"
            >
              <XIcon className="size-4" />
            </Toast.Close>
          </Toast.Root>
        ))}
        <Toast.Viewport className="fixed right-4 bottom-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 outline-none" />
      </Toast.Provider>
    </ToastContext.Provider>
  );
}
