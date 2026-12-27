import { useEffect, useId, useState } from "react";
import { Button, Label, Switch } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { backupCopies } from "../../../services/backup-copies";
import type { OpenReelBackupSettings } from "../../../types/global";

/** Desktop: where the second copy of every project goes. */
export function BackupCopySettings() {
  const t = useT();
  const id = useId();
  const backups = window.openreel?.backups;
  const [settings, setSettings] = useState<OpenReelBackupSettings | null>(null);
  const [problem, setProblem] = useState(backupCopies.problem);
  useEffect(() => {
    let live = true;
    void backups?.get().then((next) => live && setSettings(next));
    const off = backupCopies.onProblem(setProblem);
    return () => {
      live = false;
      off();
    };
  }, [backups]);
  if (!backups || !settings) return null;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor={id} className="text-xs">{t("Keep a second copy")}</Label>
          <p id={`${id}-description`} className="mt-1 text-[11px] leading-4 text-fg-2">
            {t("Every project is also saved to a folder you can open yourself")}
          </p>
        </div>
        <Switch id={id} aria-describedby={`${id}-description`} checked={settings.enabled} onCheckedChange={(on) => void backups.setEnabled(on).then(setSettings)} />
      </div>
      {settings.enabled && (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs text-fg-2" title={settings.folder}>{settings.folder}</span>
          <Button variant="outline" size="sm" type="button" onClick={() => void backups.pickFolder(t("Choose a folder for the second copy of your projects")).then(setSettings)}>
            {t("Change folder")}
          </Button>
        </div>
      )}
      {settings.enabled && problem && (
        <p role="alert" className="text-xs text-status-error">
          {t("The last copy could not be written there. Check that the drive is connected, or choose another folder.")}
        </p>
      )}
    </div>
  );
}
