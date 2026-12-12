import { cn } from '@/lib/cn';

export type StatusIndicatorTone = 'emerald' | 'sky' | 'amber' | 'neutral';

export interface StatusIndicatorProps {
  label: string;
  connected: boolean;
  /** Optional explicit status label (e.g., 'Supabase Edge Function', 'Unavailable') instead of binary Connected / Not Configured. */
  statusText?: string;
  /** Optional visual tone override; defaults to 'emerald' when connected and 'neutral' otherwise. */
  tone?: StatusIndicatorTone;
  /** Optional hover tooltip explaining the configured transport or verification state. */
  title?: string;
  className?: string;
}

const TONE_CONTAINER_CLASSES: Record<StatusIndicatorTone, string> = {
  emerald: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  sky: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  amber: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  neutral: 'border-slate-700/80 bg-slate-900/80 text-slate-400',
};

const TONE_DOT_CLASSES: Record<StatusIndicatorTone, string> = {
  emerald: 'bg-emerald-400',
  sky: 'bg-sky-400',
  amber: 'bg-amber-400',
  neutral: 'bg-slate-500',
};

/**
 * Honest connection and architecture status indicator for Supabase, AI Proxy, and IoT integrations.
 */
export function StatusIndicator({
  label,
  connected,
  statusText,
  tone,
  title,
  className,
}: StatusIndicatorProps) {
  const resolvedTone: StatusIndicatorTone = tone ?? (connected ? 'emerald' : 'neutral');
  const resolvedText = statusText ?? (connected ? 'Connected' : 'Not Configured');

  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium',
        TONE_CONTAINER_CLASSES[resolvedTone],
        className
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', TONE_DOT_CLASSES[resolvedTone])} />
      <span>
        {label}: {resolvedText}
      </span>
    </span>
  );
}
