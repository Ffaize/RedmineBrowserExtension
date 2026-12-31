import { useEffect, useState, type ReactElement } from 'react';
import { useSettings, useTheme } from '../../components/hooks';
import { Spinner } from '../../components/ui';
import SettingsPage from './SettingsPage';
import Wizard from './Wizard';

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

  return (
    <div className="min-h-screen bg-bg">
      {!settings.setupDone || hash === 'wizard'
        ? <Wizard settings={settings} onDone={() => setHash('')} />
        : <SettingsPage settings={settings} section={hash} onSection={setHash} />}
    </div>
  );
}
