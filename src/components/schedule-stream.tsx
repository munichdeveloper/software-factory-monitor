import { Suspense } from 'react';
import { ScheduleLoading, ScheduleSection, scheduleRoles } from '@/components/acceptance-board';
import { loadSchedule } from '@/lib/load';

type Section = 'acceptance' | 'testruns' | 'docs';

async function ScheduleLoader({ section, base }: { section: Section; base: string }) {
  const schedule = await loadSchedule();
  return <ScheduleSection schedule={schedule} roles={scheduleRoles(section)} base={base} />;
}

/** The "Zeitplan" section, streamed in after the page so a slow broker does not block it. */
export function StreamedSchedule({ section, base }: { section: Section; base: string }) {
  return (
    <Suspense fallback={<ScheduleLoading />}>
      <ScheduleLoader section={section} base={base} />
    </Suspense>
  );
}
