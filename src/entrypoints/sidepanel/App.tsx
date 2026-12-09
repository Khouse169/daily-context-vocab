import { useState } from 'react';
import { BackupModal } from './components/BackupModal';
import { BackupReminder } from './components/BackupReminder';
import { DailyView } from './components/DailyView';
import { SettingsView } from './components/SettingsView';
import { btn, useSettings } from './lib';

type View = 'daily' | 'settings';

export default function App() {
  const settings = useSettings();
  const [view, setView] = useState<View>('daily');
  const [skippedOnboarding, setSkippedOnboarding] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);

  if (!settings) {
    return <p className="p-4 text-sm text-slate-500">Loading…</p>;
  }

  if (!settings.apiKey && !skippedOnboarding) {
    return <SettingsView settings={settings} onboarding onDone={() => setSkippedOnboarding(true)} />;
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 flex items-center gap-1 border-b border-slate-200 bg-white px-3 py-2">
        <span className="flex-1 text-sm font-semibold">Daily Context Vocab</span>
        <button type="button" className={btn.ghost} onClick={() => setBackupOpen(true)}>
          Backup
        </button>
        <button
          type="button"
          className={btn.ghost}
          onClick={() => setView(view === 'settings' ? 'daily' : 'settings')}
        >
          {view === 'settings' ? 'Close' : 'Settings'}
        </button>
      </header>

      <BackupReminder settings={settings} onBackup={() => setBackupOpen(true)} />

      {view === 'settings' ? (
        <SettingsView settings={settings} onDone={() => setView('daily')} />
      ) : (
        <DailyView settings={settings} onOpenSettings={() => setView('settings')} />
      )}

      {backupOpen && <BackupModal onClose={() => setBackupOpen(false)} />}
    </div>
  );
}
