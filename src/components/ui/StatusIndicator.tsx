import { cn } from '@/lib/cn';

export interface StatusIndicatorProps {
  label: string;
  connected: boolean;
  className?: string;
}

/**
 * Honest connection status indicator for Supabase, AI Proxy, and IoT integrations.
 */
export function StatusIndicator({ label, connected, className }: StatusIndicatorProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium',
        connected
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          : 'border-slate-700/80 bg-slate-900/80 text-slate-400',
        className
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          connected ? 'bg-emerald-400' : 'bg-slate-500'
        )}
      />
      <span>
        {label}: {connected ? 'Connected' : 'Not Configured'}
      </span>
    </span>
  );
}
