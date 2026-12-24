import React from 'react';
import HeroSection from './sections/HeroSection';
import PainPointsSection from './sections/PainPointsSection';
import TheaterSection from './sections/TheaterSection';
import PersonaSection from './sections/PersonaSection';
import MemoryLayersSection from './sections/MemoryLayersSection';
import RecallSection from './sections/RecallSection';
import SkillCardsSection from './sections/SkillCardsSection';
import BeliefLedgerSection from './sections/BeliefLedgerSection';
import IsolationSection from './sections/IsolationSection';
import SelfHostSection from './sections/SelfHostSection';
import StartSection from './sections/StartSection';
import FinalCtaSection from './sections/FinalCtaSection';
import MemoryThread from '@client/src/components/landing/MemoryThread';

const LandingPage: React.FC = () => {
  return (
    <>
      <HeroSection />
      <PainPointsSection />
      <TheaterSection />
      <MemoryThread />
      <PersonaSection />
      <MemoryLayersSection />
      <RecallSection />
      <SkillCardsSection />
      <BeliefLedgerSection />
      <IsolationSection />
      <SelfHostSection />
      <StartSection />
      <FinalCtaSection />
    </>
  );
};

export default LandingPage;
