import { Component } from 'react';
import { detectLanguage, translator } from '../lib/i18n.js';
import { load } from '../lib/storage.js';

class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const t = translator(load('settings', {}).lang ?? detectLanguage());
    return (
      <main className="mx-auto flex h-full max-w-lg flex-col justify-center px-6" role="alert">
        <h1 className="font-hud text-5xl font-extrabold italic leading-none text-paint">{t('crashTitle')}</h1>
        <p className="mt-4 text-lg">{t('crashText')}</p>
        <button type="button" className="btn-go mt-8 self-start" onClick={() => window.location.reload()}>{t('reload')}</button>
      </main>
    );
  }
}

export default ErrorBoundary;
