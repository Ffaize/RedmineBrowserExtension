import { useEffect, useState, type ReactElement } from 'react';
import { useSettings, useTheme } from '../../components/hooks';
import { Spinner } from '../../components/ui';
import SettingsPage from './SettingsPage';
import MeetingsSettings from './MeetingsSettings';
import Wizard from './Wizard';
import TasksSettings from './TasksSettings';

function useHash(): [string, (h: string) => void] {
  const [hash, setHash] = useState(window.location.hash.replace('#', ''));
  useEffect(() => {
    const on = (): void => setHash(window.location.hash.replace('#', ''));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [hash, (h: string) => { window.location.hash = h; }];
}

export default function App(): ReactElement {
  const { settings } = useSettings();
  const [hash, setHash] = useHash();
  useTheme(settings?.view.theme);

  if (!settings) return <div className="flex min-h-screen items-center justify-center"><Spinner size={24} /></div>;

  const page = !settings.setupDone || hash === 'wizard' ? 'wizard' : hash === 'meetings' ? 'meetings' : hash === 'tasks' ? 'tasks' : 'main';

  return (
    <div className="min-h-screen bg-bg">
      {page === 'wizard' && <Wizard settings={settings} onDone={() => setHash('')} />}
      {page === 'meetings' && <MeetingsSettings settings={settings} onBack={() => setHash('')} />}
      {page === 'tasks' && <TasksSettings settings={settings} onBack={() => setHash('')} />}
      {page === 'main' && <SettingsPage settings={settings} openMeetings={() => setHash('meetings')} openTasks={() => setHash('tasks')} openWizard={() => setHash('wizard')} />}
    </div>
  );
}
