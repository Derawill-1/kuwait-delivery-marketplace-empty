import RiderSplash from "./RiderSplash";
import './design-system/legacy-compat.css';
import { lazy, Suspense } from 'react';
const LazyApp = lazy(() => import("./App.tsx"));
const App = (props: any) => <Suspense fallback={<div className="md3-loading" role="status">Loading RABTA…</div>}><LazyApp {...props} /></Suspense>;

const LazyVendorApp = lazy(() => import("./VendorApp.tsx"));
const VendorApp = (props: any) => <Suspense fallback={<div className="md3-loading" role="status">Loading RABTA…</div>}><LazyVendorApp {...props} /></Suspense>;

const LazyRiderApp = lazy(() => import("./RiderApp.tsx"));
const RiderApp = (props: any) => <Suspense fallback={<div className="md3-loading" role="status">Loading RABTA…</div>}><LazyRiderApp {...props} /></Suspense>;

const LazyAdminApp = lazy(() => import("./AdminApp.tsx"));
const AdminApp = (props: any) => <Suspense fallback={<div className="md3-loading" role="status">Loading RABTA…</div>}><LazyAdminApp {...props} /></Suspense>;

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'




import './design-system/tokens.css'
import './design-system/project-wide.css'

const path = window.location.pathname.replace(/\/+$/, '') || '/'

const isAdminPage = path === '/admin' || path.startsWith('/admin/')
const isRiderAppPage = path === '/rider/app' || path.startsWith('/rider/app/')
const isPublicRiderPage = path === '/rider'
const isVendorPage = path === '/vendor' || path.startsWith('/vendor/')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAdminPage
      ? <><RiderSplash role="admin" /><AdminApp /></>
      : isRiderAppPage
        ? <><RiderSplash role="rider" /><RiderApp /></>
        : isVendorPage
          ? <><RiderSplash role="vendor" /><VendorApp /></>
          : isPublicRiderPage
            ? <App initialPage="download" />
            : <App />}
  </StrictMode>,
)

import './design-system/rtl-foundation.css';

import './design-system/components.css';
