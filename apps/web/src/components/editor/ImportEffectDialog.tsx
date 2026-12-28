import { useId, useRef, useState } from "react";
import { Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Textarea } from "@openreel/ui";
import { Copy, FileUp } from "lucide-react";
import { useT } from "@openreel/i18n/react";
import { importMyEffects, type EffectImport } from "../../services/my-effects";
import { toast } from "../../stores/notification-store";

/** Paste an answer or pick files. What works is kept; what does not says why, in words that can be pasted back. */
export function ImportEffectDialog({ close }: { close: () => void }) {
  const t = useT(), id = useId(), files = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<EffectImport["failed"]>([]);
  const report = failed.map(({ name, problems }) => `${name}\n${problems.map((problem) => `- ${problem}`).join("\n")}`).join("\n\n");
  const add = async (texts: readonly string[]) => {
    setBusy(true);
    setError(null);
    setFailed([]);
    try {
      const done = [];
      for (const one of texts) done.push(await importMyEffects(one));
      const added = done.flatMap((one) => one.added), bad = done.flatMap((one) => one.failed);
      if (added.length) toast.success(t("Added to My effects"), added.join(", "));
      if (bad.length) setFailed(bad);
      else if (added.length) close();
      else setError(t("There is no effect in this text. It needs the settings and the shader code, as two code blocks or one .json file."));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Import effect")}</DialogTitle>
          <DialogDescription>{t("Paste the whole answer, with the settings and the code. Several effects at once are fine.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor={id}>{t("Effect text")}</Label>
          <Textarea id={id} rows={9} className="font-mono text-xs" spellCheck={false} value={text} disabled={busy} onChange={(event) => setText(event.target.value)} />
        </div>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {failed.length > 0 && (
          <Alert variant="destructive">
            <AlertDescription className="space-y-2">
              <p>{t("These need a fix. Copy the list and paste it back to whoever wrote them.")}</p>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap text-xs">{report}</pre>
              <Button variant="secondary" size="sm" className="gap-1.5" onClick={() => void navigator.clipboard.writeText(report).then(() => toast.success(t("Copied")))}><Copy size={13} aria-hidden />{t("Copy the list")}</Button>
            </AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <input ref={files} type="file" hidden multiple accept=".json,.txt,.md,application/json,text/plain" aria-label={t("Effect files")} onChange={async (event) => {
            const chosen = [...(event.target.files ?? [])];
            event.target.value = "";
            if (chosen.length) void add(await Promise.all(chosen.map((file) => file.text())));
          }} />
          <Button variant="secondary" className="gap-1.5" disabled={busy} onClick={() => files.current?.click()}><FileUp size={14} aria-hidden />{t("Choose files")}</Button>
          <Button disabled={busy || !text.trim()} onClick={() => void add([text])}>{busy ? t("Checking…") : t("Add")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
