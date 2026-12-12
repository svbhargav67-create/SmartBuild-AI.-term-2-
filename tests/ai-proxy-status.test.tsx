import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AppEnvironment } from '@/config/env';

const mockEnv: AppEnvironment = vi.hoisted(() => ({
  appName: 'SmartBuild AI',
  appEnv: 'production',
  supabaseUrl: 'https://djtbdkajjeamtgmznmcg.supabase.co',
  supabasePublishableKey: 'sb_publishable_test_key',
  supabaseConfigError: null,
  aiProxyUrl: null,
  adaptionProxyUrl: null,
  adaptionModelId: null,
  isSupabaseConfigured: true,
  isAiProxyConfigured: false,
  isAdaptionConfigured: false,
}));

vi.mock('@/config/env', () => ({
  env: mockEnv,
}));

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: false,
  }),
}));

vi.mock('@/features/landing/scene/ArchitecturalBuildingCanvas', () => ({
  ArchitecturalBuildingCanvas: () => <div data-testid="three-canvas-stub" />,
}));

import { HeroSection } from '@/features/landing/sections/HeroSection';
import { PublicFooter } from '@/components/layout/PublicFooter';
import { StatusIndicator } from '@/components/ui/StatusIndicator';

describe('Landing page & footer AI Proxy status indicator', () => {
  afterEach(() => {
    cleanup();
    mockEnv.isSupabaseConfigured = true;
    mockEnv.adaptionProxyUrl = null;
    mockEnv.aiProxyUrl = null;
    mockEnv.isAiProxyConfigured = false;
  });

  it('HeroSection displays "AI Proxy: Supabase Edge Function" in production without VITE_ADAPTION_PROXY_URL or VITE_AI_PROXY_URL', () => {
    render(
      <MemoryRouter>
        <HeroSection />
      </MemoryRouter>
    );

    expect(screen.getByText('Supabase: Connected')).toBeTruthy();
    expect(screen.getByText('AI Proxy: Supabase Edge Function')).toBeTruthy();
    expect(screen.queryByText('AI Proxy: Not Configured')).toBeNull();
    expect(screen.queryByText('AI Proxy: Connected')).toBeNull();
  });

  it('PublicFooter displays "AI Proxy: Supabase Edge Function" in production instead of "Not Configured"', () => {
    render(
      <MemoryRouter>
        <PublicFooter />
      </MemoryRouter>
    );

    expect(screen.getByText('Supabase Backend: Connected')).toBeTruthy();
    expect(screen.getByText('AI Proxy: Supabase Edge Function')).toBeTruthy();
    expect(screen.queryByText('AI Proxy: Not Configured')).toBeNull();
    expect(screen.queryByText('AI Proxy: Connected')).toBeNull();
  });

  it('HeroSection and PublicFooter show "AI Proxy: Not Configured" when neither Supabase nor a custom proxy is configured', () => {
    mockEnv.isSupabaseConfigured = false;
    mockEnv.adaptionProxyUrl = null;

    const { unmount } = render(
      <MemoryRouter>
        <HeroSection />
      </MemoryRouter>
    );
    expect(screen.getByText('AI Proxy: Not Configured')).toBeTruthy();
    unmount();

    render(
      <MemoryRouter>
        <PublicFooter />
      </MemoryRouter>
    );
    expect(screen.getByText('AI Proxy: Not Configured')).toBeTruthy();
  });

  it('StatusIndicator accurately supports Unavailable and Verified Connected states', () => {
    const { rerender } = render(
      <StatusIndicator label="AI Proxy" connected={true} statusText="Unavailable" tone="amber" />
    );
    expect(screen.getByText('AI Proxy: Unavailable')).toBeTruthy();

    rerender(
      <StatusIndicator label="AI Proxy" connected={true} statusText="Connected" tone="emerald" />
    );
    expect(screen.getByText('AI Proxy: Connected')).toBeTruthy();
  });
});
