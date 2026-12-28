import { useEffect, useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { DASHBOARD_API_PATHS, type SessionCodeResponse } from '@mcpier/shared';
import { api, describeError } from '@/lib/api';
import { CopyButton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** `m:ss`, seconds zero-padded. */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The link as this browser reaches the gateway: always 127.0.0.1 (localhost pages redirect there). */
const linkOf = (answer: SessionCodeResponse) => `${window.location.origin}${answer.path}`;

/**
 * Settings → Signed-in browsers → Sign in another browser (change 023): a one-time hand-off link to
 * paste into another browser or a private window on this computer. The code is asked for on a
 * click (never from an effect, which StrictMode runs twice) and kept in this component only: it
 * never goes into the page's address, the query cache or the console.
 */
export function SignInLinkDialog() {
  const [open, setOpen] = useState(false);
  const [deadline, setDeadline] = useState<number>();
  const [now, setNow] = useState(() => Date.now());
  const fieldId = useId();
  const expiredId = useId();
  const code = useMutation({
    mutationFn: () => api.post<SessionCodeResponse>(DASHBOARD_API_PATHS.sessionCode),
    onMutate: () => setDeadline(undefined),
    onSuccess: (answer) => {
      const start = Date.now();
      setNow(start);
      setDeadline(start + answer.expiresInSeconds * 1000);
    },
  });
  const remaining = deadline === undefined ? undefined : (deadline - now) / 1000;
  const expired = remaining !== undefined && remaining <= 0;

  useEffect(() => {
    if (deadline === undefined || !open) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline, open]);

  const newLink = () => code.mutate();
  const link = code.data && !expired && deadline !== undefined ? linkOf(code.data) : '';

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true);
          newLink();
        }}
      >
        Sign in another browser
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setDeadline(undefined);
            code.reset();
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Sign in another browser</DialogTitle>
            <DialogDescription>
              Open this link in another browser or a private window on this computer. It works once, for the
              next 60 seconds.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={fieldId} className="sr-only">
              Sign-in link
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id={fieldId}
                readOnly
                disabled={expired || code.isPending || code.isError}
                value={code.isPending ? 'Making a link…' : link}
                aria-describedby={expired ? expiredId : undefined}
                className="font-mono text-xs"
                onFocus={(event) => event.currentTarget.select()}
              />
              {link ? (
                <CopyButton text={link} label="Copy the sign-in link" copiedText="Link copied" />
              ) : null}
            </div>
            {code.isError ? (
              <p role="alert" className="text-tone-bad-text m-0 text-sm">
                {describeError(code.error).message}
              </p>
            ) : null}
            {expired ? (
              <p id={expiredId} className="text-muted-foreground m-0 text-sm">
                This link has expired
              </p>
            ) : remaining !== undefined ? (
              <p className="text-muted-foreground m-0 text-sm" aria-live="polite">
                Expires in {formatCountdown(remaining)}
              </p>
            ) : null}
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="outline" disabled={code.isPending} onClick={newLink}>
              New link
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
