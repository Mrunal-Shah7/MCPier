import * as React from 'react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

/** Whether this browser can mask a text field itself (Chrome, Edge, Safari and Firefox can). */
const canMask = () => typeof CSS !== 'undefined' && CSS.supports?.('-webkit-text-security', 'disc') === true;

/**
 * A field for a secret value that is not this browser's password. A real password field makes the
 * browser take the form for a sign-in: it fills in a saved login by itself (name and value), and
 * offers to save the secret. So this is a text field with its characters masked; where the browser
 * cannot mask one, it is a password field that asks for a new password (which is not filled in).
 */
export function SecretInput({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  const masked = canMask();
  return (
    <Input
      type={masked ? 'text' : 'password'}
      autoComplete={masked ? 'off' : 'new-password'}
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck={false}
      data-1p-ignore=""
      data-lpignore="true"
      data-secret-input=""
      className={cn(masked && 'secret-text', className)}
      {...props}
    />
  );
}
