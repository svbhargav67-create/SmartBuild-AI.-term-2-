import { motion } from 'framer-motion';
import { Building2, Home, BedDouble, Shield, GraduationCap, Check } from 'lucide-react';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { Card } from '@/components/ui/Card';
import { BUILDING_TYPES, type BuildingType } from '@/types/organization';

const ICON_MAP: Record<BuildingType, typeof Building2> = {
  apartment: Building2,
  hostel: BedDouble,
  pg: Home,
  gated_community: Shield,
  student_residence: GraduationCap,
};

export function BuildingTypesSection() {
  return (
    <section
      id="solutions"
      className="relative border-t border-slate-800/70 bg-obsidian-900/35 py-24 lg:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="Multi-Building Solutions"
          title="Purpose-built for five distinct residential models."
          description="SmartBuild AI never auto-selects a building type or merges unrelated settings. Each property in an organization is configured independently so apartments, hostels, and PGs only load the modules they actually need."
        />

        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {BUILDING_TYPES.map((type, index) => {
            const Icon = ICON_MAP[type.id];
            return (
              <motion.div
                key={type.id}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.45, delay: index * 0.06 }}
              >
                <Card interactive className="flex h-full flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-500/25 bg-sky-500/10 text-sky-400">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
                        Independent Config
                      </span>
                    </div>
                    <h3 className="mt-5 text-xl font-bold text-white">{type.label}</h3>
                    <p className="mt-1 text-xs font-medium text-sky-300/90">{type.tagline}</p>
                    <p className="mt-3 text-sm leading-relaxed text-slate-400">
                      {type.description}
                    </p>
                  </div>

                  <ul className="mt-6 space-y-2 border-t border-slate-800/80 pt-4">
                    {type.specificModules.map((mod) => (
                      <li
                        key={mod}
                        className="flex items-center gap-2 text-xs font-medium text-slate-300"
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span>{mod}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              </motion.div>
            );
          })}

          {/* Multi-Property Card */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.45, delay: 0.3 }}
          >
            <Card className="flex h-full flex-col justify-between border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-obsidian-900/90 to-obsidian-900">
              <div>
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-sky-400">
                  Portfolio Scale
                </span>
                <h3 className="mt-3 text-xl font-bold text-white">
                  Multiple Buildings. One Organization.
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-slate-300">
                  Property management companies and institutional operators can manage several
                  buildings under a single organization account. Selecting or updating one building
                  never mutates another building’s setup.
                </p>
              </div>
              <div className="mt-6 rounded-xl border border-slate-800 bg-obsidian-950/75 p-4 text-xs text-slate-400">
                Explicit onboarding configuration: Organization name, building type, floors, units,
                capacity, currency, and admin assignment.
              </div>
            </Card>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
