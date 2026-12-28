import { Notice } from '@/components';

/** The live section. Until projects are prepared on a Sprite it says so, rather than showing an example. */
export function TrySection() {
  return (
    <section id="try" className="ytc-root" data-theme="morning">
      <h2>Try it live</h2>
      <p>Choose a project. The ghosts run its tests on all three dates while you watch.</p>
      <Notice level={3} title="No projects are ready yet. Check back soon." />
    </section>
  );
}
