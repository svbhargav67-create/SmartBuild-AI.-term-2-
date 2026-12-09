import { Suspense, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { ContactShadows, Float } from '@react-three/drei';
import { Box, Layers } from 'lucide-react';
import { SmartBuildingModel } from '@/features/landing/scene/SmartBuildingModel';
import { BuildingFallbackVisual } from '@/features/landing/scene/BuildingFallbackVisual';

export interface ArchitecturalBuildingCanvasProps {
  scrollProgressRef: React.MutableRefObject<number>;
  activeChapter: number;
  mode: 'hero' | 'story';
  onSelectChapter?: (index: number) => void;
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

export function ArchitecturalBuildingCanvas({
  scrollProgressRef,
  activeChapter,
  mode,
  onSelectChapter,
}: ArchitecturalBuildingCanvasProps) {
  const [webglAvailable, setWebglAvailable] = useState<boolean>(true);
  const [prefer2D, setPrefer2D] = useState<boolean>(false);

  useEffect(() => {
    setWebglAvailable(detectWebGLSupport());
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mediaQuery.matches) {
      setPrefer2D(true);
    }
  }, []);

  if (!webglAvailable || prefer2D) {
    return (
      <div className="relative h-full w-full">
        <BuildingFallbackVisual
          activeChapter={activeChapter < 0 ? 1 : activeChapter}
          onSelectChapter={onSelectChapter}
          reason={!webglAvailable ? 'WebGL Unavailable' : '2D Performance Mode'}
        />
        {webglAvailable ? (
          <button
            type="button"
            onClick={() => setPrefer2D(false)}
            className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-obsidian-950/85 px-3 py-1.5 text-xs font-medium text-slate-200 backdrop-blur hover:border-sky-400/50"
          >
            <Box className="h-3.5 w-3.5 text-sky-400" />
            Switch to 3D
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-3xl border border-slate-800/80 bg-gradient-to-b from-obsidian-900/90 via-obsidian-950 to-obsidian-950 shadow-glass-lg">
      {/* Subtle architectural radial glow behind tower */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(56, 189, 248, 0.16), transparent 62%)',
        }}
      />

      <Canvas
        shadows
        dpr={[1, 1.75]}
        camera={{ position: [7.4, 4.4, 7.8], fov: 36, near: 0.1, far: 100 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#070B14']} />
        <fog attach="fog" args={['#070B14', 14, 28]} />

        <ambientLight intensity={0.55} />
        <directionalLight
          position={[8, 12, 8]}
          intensity={1.35}
          color="#E0F2FE"
          castShadow
          shadow-mapSize={[1024, 1024]}
        />
        <pointLight position={[-6, 4, -5]} intensity={1.1} color="#38BDF8" />
        <pointLight position={[5, -1, 5]} intensity={0.6} color="#F59E0B" />

        <Suspense fallback={null}>
          <Float
            speed={mode === 'hero' ? 1.2 : 0.4}
            rotationIntensity={0.04}
            floatIntensity={mode === 'hero' ? 0.18 : 0.05}
          >
            <SmartBuildingModel
              scrollProgressRef={scrollProgressRef}
              activeChapter={activeChapter}
              mode={mode}
            />
          </Float>
          <ContactShadows
            position={[0, -2.72, 0]}
            opacity={0.45}
            scale={14}
            blur={2.4}
            far={6}
            color="#020617"
          />
        </Suspense>
      </Canvas>

      {/* 2D Fallback Toggle for low-power devices */}
      <button
        type="button"
        onClick={() => setPrefer2D(true)}
        className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-obsidian-950/80 px-3 py-1.5 text-xs font-medium text-slate-300 backdrop-blur transition-colors hover:border-sky-400/50 hover:text-white"
        title="Switch to lightweight 2D cutaway mode"
      >
        <Layers className="h-3.5 w-3.5 text-sky-400" />
        2D Mode
      </button>

      {/* Bottom HUD badge */}
      <div className="pointer-events-none absolute bottom-4 left-4 right-4 flex items-center justify-between text-[11px] font-mono text-slate-400">
        <span className="rounded-full border border-slate-800 bg-obsidian-950/80 px-3 py-1 backdrop-blur">
          {mode === 'hero'
            ? 'INTERACTIVE 3D ARCHITECTURAL TWIN'
            : `EXPLODED FLOOR VIEW · LEVEL 0${Math.max(0, activeChapter)}`}
        </span>
        <span className="hidden rounded-full border border-slate-800 bg-obsidian-950/80 px-3 py-1 backdrop-blur sm:inline-block">
          SCROLL TO EXPAND FLOORS
        </span>
      </div>
    </div>
  );
}
