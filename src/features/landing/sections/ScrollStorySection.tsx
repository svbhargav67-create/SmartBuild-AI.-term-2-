import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { CheckCircle2 } from 'lucide-react';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { ArchitecturalBuildingCanvas } from '@/features/landing/scene/ArchitecturalBuildingCanvas';
import { ARCHITECTURAL_CHAPTERS } from '@/features/landing/scene/sceneConfig';
import { cn } from '@/lib/cn';

gsap.registerPlugin(ScrollTrigger);

export function ScrollStorySection() {
  const containerRef = useRef<HTMLDivElement>(null);
  const chapterRefs = useRef<(HTMLDivElement | null)[]>([]);
  const scrollProgressRef = useRef<number>(0);
  const [activeChapter, setActiveChapter] = useState<number>(0);

  useEffect(() => {
    const ctx = gsap.context(() => {
      if (!containerRef.current) return;

      ScrollTrigger.create({
        trigger: containerRef.current,
        start: 'top top+=100',
        end: 'bottom bottom-=100',
        scrub: 0.6,
        onUpdate: (self) => {
          scrollProgressRef.current = self.progress;
          const idx = Math.min(
            ARCHITECTURAL_CHAPTERS.length - 1,
            Math.max(0, Math.round(self.progress * (ARCHITECTURAL_CHAPTERS.length - 1)))
          );
          setActiveChapter((prev) => (prev === idx ? prev : idx));
        },
      });
    }, containerRef);

    return () => ctx.revert();
  }, []);

  const handleSelectChapter = (index: number) => {
    setActiveChapter(index);
    scrollProgressRef.current = index / (ARCHITECTURAL_CHAPTERS.length - 1);
    const targetEl = chapterRefs.current[index];
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <section
      id="architecture"
      className="relative border-t border-slate-800/70 bg-obsidian-950 py-24 lg:py-32"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="Interactive 3D Building Architecture"
          title="Scroll through every operational layer of a smart building."
          description="As you scroll, the architectural model rotates, expands floor by floor, and reveals how each independent management module operates without leaking data or colliding across roles."
        />

        {/* Quick floor jump bar */}
        <div className="mt-8 flex flex-wrap gap-2">
          {ARCHITECTURAL_CHAPTERS.map((chapter, idx) => (
            <button
              key={chapter.id}
              type="button"
              onClick={() => handleSelectChapter(idx)}
              className={cn(
                'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all',
                activeChapter === idx
                  ? 'border-sky-400/60 bg-sky-500/15 text-white shadow-cyan-glow'
                  : 'border-slate-800 bg-obsidian-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              )}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: chapter.accentHex }}
              />
              <span>{chapter.floorCode}</span>
            </button>
          ))}
        </div>

        {/* Sticky 3D viewport + scrollable architectural narrative */}
        <div
          ref={containerRef}
          className="mt-12 grid gap-10 lg:grid-cols-12 lg:items-start"
        >
          {/* Left: Scrollable Story Chapters */}
          <div className="space-y-8 lg:col-span-5 lg:space-y-24 lg:py-8">
            {ARCHITECTURAL_CHAPTERS.map((chapter, idx) => {
              const isActive = activeChapter === idx;
              return (
                <div
                  key={chapter.id}
                  ref={(el) => {
                    chapterRefs.current[idx] = el;
                  }}
                  onClick={() => handleSelectChapter(idx)}
                  className={cn(
                    'cursor-pointer rounded-2xl border p-6 transition-all duration-300 sm:p-7',
                    isActive
                      ? 'border-sky-500/50 bg-obsidian-900/95 shadow-glass-lg'
                      : 'border-slate-800/70 bg-obsidian-900/40 opacity-75 hover:opacity-100'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'font-mono text-xs font-semibold tracking-wider',
                        chapter.accentClass
                      )}
                    >
                      {chapter.floorCode}
                    </span>
                    <span className="font-mono text-xs text-slate-500">
                      0{idx + 1} / 0{ARCHITECTURAL_CHAPTERS.length}
                    </span>
                  </div>

                  <h3 className="mt-3 text-xl font-bold text-white sm:text-2xl">
                    {chapter.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-400">
                    {chapter.description}
                  </p>

                  <ul className="mt-5 space-y-2.5 border-t border-slate-800/80 pt-4">
                    {chapter.highlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 text-xs font-medium text-slate-300"
                      >
                        <CheckCircle2
                          className={cn('mt-0.5 h-4 w-4 shrink-0', chapter.accentClass)}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {/* Right: Sticky 3D Building Viewport */}
          <div className="lg:sticky lg:top-24 lg:col-span-7">
            <div className="h-[460px] w-full sm:h-[560px] lg:h-[640px]">
              <ArchitecturalBuildingCanvas
                scrollProgressRef={scrollProgressRef}
                activeChapter={activeChapter}
                mode="story"
                onSelectChapter={handleSelectChapter}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
