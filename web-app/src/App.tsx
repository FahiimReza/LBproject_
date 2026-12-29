import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from './i18n';
import { ToastProvider } from './ui';
import Landing from './Landing';

// Code-split per role so the customer PWA never downloads the owner console.
const CustomerApp = lazy(() => import('./customer/CustomerApp'));
const WorkerApp = lazy(() => import('./worker/WorkerApp'));
const OwnerApp = lazy(() => import('./owner/OwnerApp'));

export default function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }} role="status">…</div>}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/c/*" element={<CustomerApp />} />
              <Route path="/w/*" element={<WorkerApp />} />
              <Route path="/o/*" element={<OwnerApp />} />
              <Route path="*" element={<Landing />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </I18nProvider>
  );
}
