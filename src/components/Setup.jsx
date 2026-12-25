import { useState } from 'react';
import { useSettings } from '../hooks/useSettings.js';

/** Shown when the build has no Mapbox token, or Mapbox rejects it. */
const Setup = ({ invalid, onSave, onCancel }) => {
  const { t } = useSettings();
  const [value, setValue] = useState('');
  const [bad, setBad] = useState(false);
  const submit = (e) => {
    e.preventDefault();
    const token = value.trim();
    if (/^pk\.[\w-]+\.[\w-]+$/.test(token)) onSave(token);
    else setBad(true);
  };
  return (
    <main className="scroll h-full">
      <form onSubmit={submit} className="mx-auto flex min-h-full max-w-lg flex-col justify-center px-6 py-10">
        <h1 className="font-hud text-5xl font-extrabold italic leading-none text-paint">{t('setupTitle')}</h1>
        <p className="mt-4 text-lg">{invalid ? t('setupInvalid') : t('setupIntro')}</p>
        <a className="mt-3 w-fit py-2 font-semibold text-paint underline underline-offset-4" href="https://account.mapbox.com/access-tokens/" target="_blank" rel="noreferrer">{t('setupLink')}</a>
        <label className="mt-6 block font-semibold" htmlFor="token">{t('setupLabel')}</label>
        <input id="token" className="field mt-2" value={value} onChange={(e) => { setValue(e.target.value); setBad(false); }} autoComplete="off" spellCheck="false" aria-invalid={bad} aria-describedby={bad ? 'token-error' : undefined} />
        {bad && <p id="token-error" role="alert" className="mt-2 text-alert">{t('setupFormat')}</p>}
        <button type="submit" className="btn-go mt-8">{t('setupSave')}</button>
        {onCancel && <button type="button" className="btn-quiet mt-3" onClick={onCancel}>{t('back')}</button>}
      </form>
    </main>
  );
};

export default Setup;
