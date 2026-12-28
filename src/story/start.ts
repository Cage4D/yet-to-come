const $ = (id: string) => document.getElementById(id)!;
let started: Promise<void> | undefined;

/** Starts the night once, in the browser only. The script has no cleanup, so links to and from Home are full page loads. */
export const startNight = () => (started ??= start());

async function start() {
  $('again').onclick = () => scrollTo(0, 0);
  try {
    await import('./world.js');
  } catch (error) {
    // With no WebGL at all the script stops before it can show its own plain version, so do the same here.
    console.warn(error);
    document.body.classList.add('plain');
    $('d1').textContent = '25 December';
    $('d2').textContent = '2027';
  }
  // The night has just become 13 screens tall, so a link such as /#try needs to land again.
  if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
