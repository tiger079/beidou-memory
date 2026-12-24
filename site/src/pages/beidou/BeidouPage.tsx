import { useEffect, useRef } from 'react';

import './fonts';
import AccessSection from './components/AccessSection';
import ArchitectureSection from './components/ArchitectureSection';
import BeidouFooter from './components/BeidouFooter';
import BeidouHero from './components/BeidouHero';
import CosmosBackdrop from './components/CosmosBackdrop';
import CompareSection from './components/CompareSection';
import ScrollProgress from './components/ScrollProgress';
import DataSection from './components/DataSection';
import FinalCta from './components/FinalCta';
import LessonSection from './components/LessonSection';
import PositionSection from './components/PositionSection';
import RecallSection from './components/RecallSection';
import ReflectSection from './components/ReflectSection';
import SecuritySection from './components/SecuritySection';
import StarMapSection from './components/StarMapSection';
import TrustSection from './components/TrustSection';
import WriteSection from './components/WriteSection';
import usePageMetadata from './usePageMetadata';
import useSectionScrollReveal from './useSectionScrollReveal';
import { useDesignAudit } from './designAudit';

export default function BeidouPage() {
  usePageMetadata();
  useDesignAudit();
  const pageRef = useRef<HTMLDivElement>(null);
  useSectionScrollReveal(pageRef);

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      const top = target.getBoundingClientRect().top + window.scrollY - 72;
      window.scrollTo({ top, behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      ref={pageRef}
      className="relative isolate overflow-x-hidden bg-bd-bg text-bd-fg"
    >
      <CosmosBackdrop />
      <ScrollProgress />
      <main id="main" className="contents">
        <BeidouHero />
        <CompareSection />
        <PositionSection />
        <ArchitectureSection />
        <WriteSection />
        <RecallSection />
        <StarMapSection />
        <LessonSection />
        <ReflectSection />
        <TrustSection />
        <SecuritySection />
        <AccessSection />
        <DataSection />
        <FinalCta />
      </main>
      <BeidouFooter />
    </div>
  );
}
