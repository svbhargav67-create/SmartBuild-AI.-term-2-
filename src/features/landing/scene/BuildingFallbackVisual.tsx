import { ARCHITECTURAL_CHAPTERS } from '@/features/landing/scene/sceneConfig';
import { cn } from '@/lib/cn';

export interface BuildingFallbackVisualProps {
  activeChapter: number;
  onSelectChapter?: (index: number) => void;
  reason?: string;
}

/**
 * High-craft 2D isometric architectural cutaway fallback for devices without WebGL,
 * low-power GPUs, or users who prefer reduced motion.
 */
export function BuildingFallbackVisual({
  activeChapter,
  onSelectChapter,
  reason,
}: BuildingFallbackVisualProps) {
  const reversedChapters = [...ARCHITECTURAL_CHAPTERS].reverse();

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center rounded-3xl border border-slate-800/80 bg-obsidian-900/80 p-6 sm:p-10">
      <div className="mb-4 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-400">
        <span className="h-2 w-2 rounded-full bg-sky-400" />
        <span>Architectural Cutaway View {reason ? `· ${reason}` : ''}</span>
      </div>

      <div className="flex w-full max-w-md flex-col gap-3">
        {reversedChapters.map((chapter) => {
          const isActive = activeChapter === chapter.floorIndex;
          return (
            <button
              key={chapter.id}
              type="button"
              onClick={() => onSelectChapter?.(chapter.floorIndex)}
              className={cn(
                'group relative flex items-center justify-between rounded-2xl border px-5 py-4 text-left transition-all duration-300',
                isActive
                  ? 'scale-[1.02] border-sky-400/60 bg-obsidian-800 shadow-cyan-glow'
                  : 'border-slate-800 bg-obsidian-950/70 hover:border-slate-700'
              )}
            >
              <div>
                <div className="font-mono text-[11px] font-semibold tracking-wider text-slate-400">
                  {chapter.floorCode}
                </div>
                <div className="mt-0.5 text-sm font-semibold text-white">
                  {chapter.eyebrow}
                </div>
              </div>
              <span
                className="h-3 w-3 rounded-full transition-transform duration-300 group-hover:scale-125"
                style={{
                  backgroundColor: chapter.accentHex,
                  boxShadow: isActive ? `0 0 18px ${chapter.accentHex}` : 'none',
                }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
