import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { LIMITS } from '../../../core/constants';
import type { UserSettings } from '../../../core/types';
import { countItems } from '../../../services/db';
import { btn } from '../lib';

const DAY_MS = 24 * 60 * 60 * 1000;

interface Props {
  settings: UserSettings;
  onBackup: () => void;
}

/** Shown when there is enough data to lose and no recent backup. Dismissal lasts for this session. */
export function BackupReminder({ settings, onBackup }: Props) {
  const total = useLiveQuery(countItems, [], 0);
  const [dismissed, setDismissed] = useState(false);

  const overdue =
    !settings.lastBackupAt || Date.now() - settings.lastBackupAt > LIMITS.backupReminderDays * DAY_MS;
  if (dismissed || total < LIMITS.backupReminderMinItems || !overdue) return null;

  return (
    <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <span className="flex-1">
        {settings.lastBackupAt
          ? `Your last backup was over ${LIMITS.backupReminderDays} days ago.`
          : `You have ${total} items and no backup yet.`}{' '}
        Data lives only in this browser.
      </span>
      <button type="button" className={btn.primary} onClick={onBackup}>
        Back up
      </button>
      <button type="button" className={btn.ghost} onClick={() => setDismissed(true)}>
        Later
      </button>
    </div>
  );
}
