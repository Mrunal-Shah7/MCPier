// Calls → Export… (change 041): what the filters show, as a file. The browser takes it straight from the
// gateway, so a long log does not pass through the page.
import { useState } from 'react';
import { DownloadIcon } from 'lucide-react';
import type { CallExportFormat } from '@mcpier/shared';
import { exportPath, RANGES, type CallFilters } from '@/lib/call-log';
import { Segmented } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const FORMATS = [
  { value: 'json', label: 'JSON' },
  { value: 'csv', label: 'CSV' },
] as const;

export function ExportLogDialog({
  tab,
  filters,
  onClose,
}: {
  tab: 'calls' | 'searches';
  filters: CallFilters;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<CallExportFormat>('json');
  const [bodies, setBodies] = useState(false);
  const range = RANGES.find(({ key }) => key === filters.range)!.label;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Export {tab}</DialogTitle>
          <DialogDescription>
            Saves every {tab === 'calls' ? 'call' : 'search'} that the filters on this page show (time:{' '}
            {range}), not only the ones already loaded. To save more or less, change the filters first.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Segmented label="Format" value={format} options={FORMATS} onChange={setFormat} />
          <p className="text-muted-foreground m-0 text-xs">
            {format === 'json' ? 'For programs and scripts.' : 'For Excel and other spreadsheets.'}
          </p>
        </div>
        {tab === 'calls' ? (
          <label className="flex items-start gap-2 text-[13px]">
            <Checkbox checked={bodies} onCheckedChange={(on) => setBodies(on === true)} />
            <span>
              Include arguments and results
              <span className="text-muted-foreground block text-xs">
                They can hold private data, such as the text of messages and files. Known secrets are removed.
              </span>
            </span>
          </label>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button asChild>
            {/* The gateway names the file. */}
            <a
              href={exportPath(tab, filters, { format, bodies })}
              download=""
              onClick={() => setTimeout(onClose, 0)}
            >
              <DownloadIcon aria-hidden="true" />
              Export
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
