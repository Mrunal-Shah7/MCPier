import * as React from 'react';
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import { Popover as PopoverPrimitive } from '@animate-ui/react/primitives/radix-ui';
import { cn } from '@/lib/utils';

/**
 * A select drawn by the dashboard, not the browser: the list matches the theme in light and
 * dark. Radix Select is not used because its list injects a <style> element that the CSP
 * blocks (Sprint 5 BUGS B-4); this builds on Radix Popover (non-modal, no injected styles).
 *
 * The API mirrors a native <select>: `<option>` children, `value`, and `onChange` with
 * `event.target.value`, so call sites read the same. The trigger is a `combobox` button and
 * the list a `listbox`: arrows, Home/End, Enter/Space, Escape and type-to-find all work.
 */
export interface SelectOption {
  value: string;
  label: React.ReactNode;
  text: string;
  disabled: boolean;
}

export interface SelectChangeEvent {
  target: { value: string };
}

type SelectProps = {
  id?: string;
  value?: string;
  onChange?: (event: SelectChangeEvent) => void;
  children?: React.ReactNode;
  disabled?: boolean;
  className?: string;
  wrapperClassName?: string;
  controlSize?: 'sm' | 'default';
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
};

function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

/** The `<option>` children, flattened (fragments and arrays included). */
export function optionsOf(children: React.ReactNode): SelectOption[] {
  const options: SelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement<{ value?: unknown; disabled?: boolean; children?: React.ReactNode }>(child))
      return;
    if (child.type === React.Fragment) {
      options.push(...optionsOf(child.props.children));
      return;
    }
    if (child.type !== 'option') return;
    const text = textOf(child.props.children);
    options.push({
      value: child.props.value === undefined ? text : String(child.props.value),
      label: child.props.children,
      text,
      disabled: Boolean(child.props.disabled),
    });
  });
  return options;
}

function Select({
  id,
  value,
  onChange,
  children,
  disabled,
  className,
  wrapperClassName,
  controlSize = 'default',
  ...aria
}: SelectProps) {
  const options = optionsOf(children);
  const selected = options.find((option) => option.value === value);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const typed = React.useRef({ text: '', at: 0 });
  const listId = React.useId();
  const enabled = options.flatMap((option, index) => (option.disabled ? [] : [index]));

  const openList = (start?: 'first' | 'last') => {
    const current = options.findIndex((option) => option.value === value && !option.disabled);
    setActive(
      start === 'first'
        ? (enabled[0] ?? -1)
        : start === 'last'
          ? (enabled.at(-1) ?? -1)
          : current >= 0
            ? current
            : (enabled[0] ?? -1),
    );
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    setOpen(false);
    if (option.value !== value) onChange?.({ target: { value: option.value } });
  };
  const move = (step: 1 | -1) => {
    if (enabled.length === 0) return;
    const at = enabled.indexOf(active);
    const next =
      at < 0 ? (step === 1 ? 0 : enabled.length - 1) : Math.min(Math.max(at + step, 0), enabled.length - 1);
    setActive(enabled[next]!);
  };
  const find = (key: string) => {
    const now = Date.now();
    typed.current = {
      text: (now - typed.current.at < 700 ? typed.current.text : '') + key.toLowerCase(),
      at: now,
    };
    const match = enabled.find((index) => options[index]!.text.toLowerCase().startsWith(typed.current.text));
    return match;
  };

  const onTriggerKey = (event: React.KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      openList(event.key === 'ArrowUp' ? 'last' : undefined);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const match = find(event.key);
      if (match !== undefined) choose(match);
    }
  };
  const onListKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setActive((event.key === 'Home' ? enabled[0] : enabled.at(-1)) ?? -1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Tab') {
      setOpen(false);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const match = find(event.key);
      if (match !== undefined) setActive(match);
    }
  };

  React.useEffect(() => {
    if (open && active >= 0)
      document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, listId]);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(next) => (next ? openList() : setOpen(false))}>
      <div className={cn('relative w-fit', wrapperClassName)} data-slot="select-wrapper">
        <PopoverPrimitive.Trigger asChild>
          <button
            type="button"
            id={id}
            value={value}
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-label={aria['aria-label']}
            aria-invalid={aria['aria-invalid']}
            aria-describedby={aria['aria-describedby']}
            disabled={disabled}
            data-slot="select"
            data-size={controlSize}
            onKeyDown={onTriggerKey}
            className={cn(
              'border-input bg-card text-foreground shadow-control motion-control focus-visible:border-ring focus-visible:ring-ring/20 focus-visible:outline-none aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 hover:border-faint hover:bg-hover flex w-full items-center justify-between gap-2 rounded-lg border py-2 pr-2.5 pl-3 text-left text-[13px] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-9 data-[size=sm]:h-8 data-[size=sm]:py-1 aria-expanded:border-ring aria-expanded:ring-[3px] aria-expanded:ring-ring/15',
              className,
            )}
          >
            <span className={cn('min-w-0 truncate', !selected && 'text-muted-foreground')}>
              {selected ? selected.label : ''}
            </span>
            <ChevronDownIcon
              aria-hidden="true"
              className="text-muted-foreground motion-state size-4 shrink-0 opacity-60 [[aria-expanded=true]>&]:rotate-180"
            />
          </button>
        </PopoverPrimitive.Trigger>
      </div>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById(listId)?.focus();
          }}
          data-slot="select-content"
          className="bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.97] data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1 z-50 max-h-[min(18rem,var(--radix-popover-content-available-height))] min-w-(--radix-popover-trigger-width) origin-(--radix-popover-content-transform-origin) overflow-y-auto rounded-xl border p-[5px] shadow-menu"
        >
          <ul
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label={aria['aria-label']}
            aria-labelledby={aria['aria-label'] ? undefined : id}
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            onKeyDown={onListKey}
            className="m-0 list-none p-0 outline-none"
          >
            {options.map((option, index) => (
              <li
                key={`${option.value}-${index}`}
                id={`${listId}-${index}`}
                data-value={option.value}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled || undefined}
                data-active={index === active || undefined}
                onPointerMove={() => !option.disabled && setActive(index)}
                onClick={() => choose(index)}
                className="motion-control data-[active]:bg-accent data-[active]:text-accent-foreground relative flex min-h-9 cursor-default items-center gap-2 rounded-[7px] py-2 pr-8 pl-2.5 text-[13px] select-none aria-selected:bg-brand-wash aria-selected:font-[570] aria-selected:text-brand-text aria-disabled:pointer-events-none aria-disabled:opacity-50"
              >
                <span className="min-w-0 truncate">{option.label}</span>
                {option.value === value ? (
                  <CheckIcon aria-hidden="true" className="text-brand absolute right-2 size-4" />
                ) : null}
              </li>
            ))}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export { Select };
