import { useEffect, useRef, useState } from "react";
import { translateNow } from "@openreel/i18n/translate";
import { ChevronDown, FileVideo, Loader2, X } from "@/icons/lucide-compat";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@openreel/ui";
import type { AutoSaveMetadata } from "../../services/auto-save";
import { useT } from "@openreel/i18n/react";

interface Props {
  /** Newest first. */
  saves: AutoSaveMetadata[];
  onRecover: (saveId: string) => boolean | void | Promise<boolean | void>;
  onDismiss: () => void;
}
const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
function formatDate(timestamp: number): string {
  try {
    return dateFormatter.format(timestamp);
  } catch {
    return translateNow("Unknown date");
  }
}
function formatTimeAgo(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (!Number.isFinite(seconds)) return translateNow("at an unknown time");
  if (seconds < 60) return translateNow("just now");
  const amount =
    seconds < 3600
      ? Math.floor(seconds / 60)
      : seconds < 86400
        ? Math.floor(seconds / 3600)
        : Math.floor(seconds / 86400);
  if (seconds < 3600) {
    return translateNow(amount === 1 ? "{amount} minute ago" : "{amount} minutes ago", { amount });
  }
  if (seconds < 86400) {
    return translateNow(amount === 1 ? "{amount} hour ago" : "{amount} hours ago", { amount });
  }
  return translateNow(amount === 1 ? "{amount} day ago" : "{amount} days ago", { amount });
}

/** Shown after the app was cut off. One button: carry on with the newest save. Older saves are a click further away. */
export function RecoveryDialog({ saves, onRecover, onDismiss }: Props) {
  const t = useT();
  const [older, setOlder] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, []);
  const latest = saves[0];
  const previous = saves.slice(1);
  const dismiss = () => {
    if (!busy.current) onDismiss();
  };
  async function open(id: string) {
    if (busy.current) return;
    busy.current = true;
    setOpening(id);
    setError("");
    let failed = false;
    try {
      failed = (await onRecover(id)) === false;
    } catch {
      failed = true;
    }
    busy.current = false;
    if (!failed || !mounted.current) return;
    setError(translateNow("This copy could not be opened. Try again, or choose an older copy below."));
    setOpening(null);
    if (previous.length) setOlder(true);
  }
  if (!latest) return null;
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      <DialogContent
        hideCloseButton
        className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-sm flex-col gap-0 overflow-hidden border-border bg-bg-1 p-0 text-fg shadow-xl"
        onEscapeKeyDown={(event) => {
          if (busy.current) event.preventDefault();
        }}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader className="shrink-0 flex-row items-start gap-3 space-y-0 px-6 pb-4 pt-6 text-left">
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-lg font-semibold leading-6 text-fg">
              {t("We saved your work")}
            </DialogTitle>
            <DialogDescription className="mt-1 text-[13px] leading-5 text-fg-muted">
              {t("TutorCut closed before you were done. Everything up to the last save is here.")}
            </DialogDescription>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label={t("Close dialog")}
            disabled={opening !== null}
            onClick={dismiss}
            className="-mr-2 -mt-1 h-7 w-7 shrink-0 max-sm:h-11 max-sm:w-11"
          >
            <X size={16} aria-hidden />
          </Button>
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto px-6 pb-6">
          <div className="flex min-w-0 items-center gap-3">
            <FileVideo size={22} aria-hidden className="shrink-0 text-fg-3" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">{latest.projectName}</p>
              <p className="text-xs text-fg-3">
                {t("Last saved")} {formatTimeAgo(latest.timestamp, now)}, {formatDate(latest.timestamp)}
              </p>
            </div>
          </div>
          {error && (
            <p role="alert" className="text-xs text-status-error">
              {error}
            </p>
          )}
          <Button
            type="button"
            autoFocus
            disabled={opening !== null}
            onClick={() => void open(latest.id)}
            className="h-10 w-full gap-2 text-sm font-medium max-sm:min-h-11"
          >
            {opening === latest.id && <Loader2 size={16} aria-hidden className="animate-spin" />}
            {opening === latest.id ? t("Opening…") : t("Open my project")}
          </Button>
          {previous.length > 0 && (
            <Collapsible open={older} onOpenChange={setOlder}>
              <CollapsibleTrigger asChild>
                <Button
                  variant="ghost"
                  type="button"
                  disabled={opening !== null}
                  className="h-7 gap-1 px-0 text-xs text-fg-3 hover:bg-transparent hover:text-fg"
                >
                  {t("Choose an older copy")}
                  <ChevronDown size={14} aria-hidden className={older ? "rotate-180" : ""} />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 max-h-52 divide-y divide-border overflow-y-auto border-y border-border">
                {previous.map((save) => (
                  <Button
                    variant="ghost"
                    key={save.id}
                    type="button"
                    aria-label={t("Open {name}", { name: save.projectName })}
                    disabled={opening !== null}
                    onClick={() => void open(save.id)}
                    className="flex h-auto w-full min-w-0 items-center justify-between gap-3 rounded-none px-1 py-2 text-left disabled:opacity-70"
                  >
                    <span className="truncate text-[13px] font-medium text-fg">{save.projectName}</span>
                    <span className="shrink-0 text-xs font-normal text-fg-3" title={formatDate(save.timestamp)}>
                      {opening === save.id ? t("Opening…") : formatTimeAgo(save.timestamp, now)}
                    </span>
                  </Button>
                ))}
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
