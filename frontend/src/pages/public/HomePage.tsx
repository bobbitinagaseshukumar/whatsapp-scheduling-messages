import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  FAQSection,
  FeaturesSection,
  FinalCTASection,
  HeroSection,
  HowItWorksSection,
  PricingSection,
  WhatsAppIntegrationSection,
} from '../../components/public';
import { usePageMeta } from '../../hooks/usePageMeta';

export function HomePage({ initialSection }: { initialSection?: string }) {
  const location = useLocation();

  usePageMeta({
    title: 'WhatsApp Scheduler — Schedule WhatsApp Messages. Stay Connected. Save Time.',
    description:
      'Plan your WhatsApp Business messages in advance, organize recipients, and manage scheduled communication from one secure dashboard.',
  });

  useEffect(() => {
    const hashSection = location.hash ? location.hash.replace(/^#/, '') : '';
    const targetId = hashSection || initialSection;

    if (!targetId) {
      return;
    }

    const element = document.getElementById(targetId);
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash, initialSection]);

  return (
    <>
      <HeroSection />
      <FeaturesSection />
      <HowItWorksSection />
      <WhatsAppIntegrationSection />
      <PricingSection />
      <FAQSection />
      <FinalCTASection />
    </>
  );
}
