import { BrowserRouter, Route, Routes } from 'react-router-dom';

import BeidouPage from './pages/beidou/BeidouPage';
import Layout from './components/Layout';

import './index.css';

const RAW_BASE = import.meta.env.BASE_URL || '/';
const BASENAME = RAW_BASE === '/' ? '/' : RAW_BASE.replace(/\/$/, '');

export default function MainApp() {
  return (
    <BrowserRouter basename={BASENAME}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<BeidouPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
