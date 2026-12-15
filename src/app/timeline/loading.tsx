import { MainNav } from '@/components/main-nav';

/** Shown at once while the broker builds a task's timeline from GitHub (a few seconds when not cached). */
export default function Loading() {
  return (
    <main className="board">
      <header className="top">
        <div>
          <MainNav current="timeline" linked />
          <h1>Zeitleiste</h1>
          <p className="muted">Zeitleiste wird aus GitHub geladen …</p>
        </div>
      </header>
    </main>
  );
}
