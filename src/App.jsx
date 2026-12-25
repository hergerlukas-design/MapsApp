import { useCallback, useState } from 'react';
import Cockpit from './components/Cockpit.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import Setup from './components/Setup.jsx';
import { SettingsContext, useSettingsState } from './hooks/useSettings.js';
import { load, save } from './lib/storage.js';

const BUILD_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
const usable = (token) => (token?.startsWith('pk.') && !token.includes('DEIN_MAPBOX') ? token : null);

const App = () => {
  const settings = useSettingsState();
  // A token entered in the app wins, so a broken build token can be replaced on the device.
  const [token, setToken] = useState(() => usable(load('token', null)) ?? usable(BUILD_TOKEN));
  const [asking, setAsking] = useState(null); // null | 'rejected' | 'change'

  const store = (next) => {
    save('token', next);
    setAsking(null);
    setToken(next);
  };
  const reject = useCallback(() => setAsking('rejected'), []);
  const change = useCallback(() => setAsking('change'), []);

  return (
    <SettingsContext value={settings}>
      <ErrorBoundary>
        {token && !asking
          ? <Cockpit token={token} onTokenRejected={reject} onChangeToken={change} />
          : <Setup invalid={asking === 'rejected'} onSave={store} onCancel={asking === 'change' ? () => setAsking(null) : null} />}
      </ErrorBoundary>
    </SettingsContext>
  );
};

export default App;
