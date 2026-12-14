// The images of a call's result (change 009), loaded from the gateway's own origin (the page's
// policy allows `img-src 'self'` only). Each says its type and size; one that was not kept says why.
import { useState } from 'react';
import { CALL_LOG_PATHS, formatImageSize, type CallImage, type CallImageNotStored } from '@mcpier/shared';

const NOT_STORED: Record<CallImageNotStored, (image: CallImage) => string> = {
  over_limit: () => 'Not stored: over the 2 MB per call limit.',
  type: (image) => `Not stored: ${image.mimeType} is not shown.`,
  invalid: () => 'Not stored: the data was not valid base64.',
};

function StoredImage({ image, position }: { image: CallImage; position: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="text-muted-foreground m-0 text-sm">This image could not be drawn.</p>;
  return (
    <img
      src={CALL_LOG_PATHS.callImage(image.callId, image.index)}
      alt={`Image ${position} of the result (${image.mimeType})`}
      loading="lazy"
      className="h-auto max-w-full rounded-md border"
      onError={() => setFailed(true)}
    />
  );
}

export function CallImages({
  images,
  callTools,
  onOpen,
}: {
  images: CallImage[];
  /** A script: the tool of each inner call, by id, so each image names its call. */
  callTools?: Map<number, string>;
  onOpen?: (id: number) => void;
}) {
  return (
    <div className="space-y-1.5" data-testid="call-images">
      <h3 className="m-0 text-sm font-semibold">
        Images <span className="text-faint font-normal">({images.length})</span>
      </h3>
      <ul className="m-0 list-none space-y-3 p-0">
        {images.map((image, position) => {
          const tool = callTools?.get(image.callId);
          return (
            <li key={`${image.callId}-${image.index}`} className="space-y-1">
              <p className="text-faint m-0 text-xs">
                {tool !== undefined ? (
                  <>
                    <button
                      type="button"
                      className="font-mono hover:underline"
                      onClick={() => onOpen?.(image.callId)}
                      disabled={!onOpen}
                    >
                      {tool}
                    </button>
                    {' · '}
                  </>
                ) : null}
                {image.mimeType} · {formatImageSize(image.bytes)}
              </p>
              {image.stored ? (
                <StoredImage image={image} position={position + 1} />
              ) : (
                <p className="text-muted-foreground m-0 text-sm">
                  {NOT_STORED[image.notStored ?? 'over_limit'](image)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
