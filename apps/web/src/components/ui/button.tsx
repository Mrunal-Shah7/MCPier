import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { Slot } from 'radix-ui';

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-[7px] rounded-lg text-[13px] font-[550] whitespace-nowrap motion-control outline-none active:translate-y-px active:scale-[0.98] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'border border-primary-edge bg-primary bg-[image:var(--primary-gradient)] text-primary-foreground shadow-primary hover:bg-primary-hover hover:bg-none active:bg-primary-hover active:bg-none',
        // Solid rose with white text, darker rose on hover, a rose focus ring: in both themes.
        // It never turns white or light on hover (Confirmed decision 7).
        destructive:
          'border border-tone-bad-strong bg-tone-bad text-white hover:bg-tone-bad-strong active:bg-tone-bad-strong focus-visible:border-tone-bad focus-visible:ring-tone-bad/40',
        // Row and menu items that delete: rose text, a soft rose background on hover.
        'destructive-ghost':
          'text-tone-bad-text hover:bg-tone-bad-soft hover:text-tone-bad-text focus-visible:ring-tone-bad/40',
        outline:
          'border border-line-2 bg-card text-foreground shadow-control hover:border-faint hover:bg-panel-2 hover:text-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-panel-3/80',
        ghost: 'text-muted-foreground hover:bg-panel-2 hover:text-foreground',
        link: 'text-brand-text underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-3.5 py-2 has-[>svg]:px-3',
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-8 gap-1.5 rounded-lg px-2.5 text-xs has-[>svg]:px-2.5',
        lg: 'h-10 rounded-lg px-5 has-[>svg]:px-4',
        icon: 'size-9',
        'icon-xs': "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8',
        'icon-lg': 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'button';

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
