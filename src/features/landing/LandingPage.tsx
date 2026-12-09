import { HeroSection } from '@/features/landing/sections/HeroSection';
import { ScrollStorySection } from '@/features/landing/sections/ScrollStorySection';
import { BuildingTypesSection } from '@/features/landing/sections/BuildingTypesSection';
import { RolesArchitectureSection } from '@/features/landing/sections/RolesArchitectureSection';
import { CapabilitiesSection } from '@/features/landing/sections/CapabilitiesSection';
import { CtaSection } from '@/features/landing/sections/CtaSection';

export function LandingPage() {
  return (
    <main>
      <HeroSection />
      <ScrollStorySection />
      <BuildingTypesSection />
      <RolesArchitectureSection />
      <CapabilitiesSection />
      <CtaSection />
    </main>
  );
}
