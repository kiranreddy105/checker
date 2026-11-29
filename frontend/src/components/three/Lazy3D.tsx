import { Suspense, lazy } from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useWebGLSupport } from '../../hooks/useWebGLSupport';
import {
  Hero2DFallback,
  Orb2DFallback,
  Scanning2DFallback,
  ThreeErrorBoundary,
} from './ThreeFallbackBoundary';

const LazyHeroScene = lazy(() => import('./HeroDocumentScene'));
const LazyScanScene = lazy(() => import('./ScanningDocument3D'));
const LazyOrbScene = lazy(() => import('./DashboardOrb3D'));

export function InteractiveHero3D() {
  const webgl = useWebGLSupport();
  const reduced = useReducedMotion();
  if (!webgl || reduced) return <Hero2DFallback />;
  return (
    <ThreeErrorBoundary fallback={<Hero2DFallback />}>
      <Suspense fallback={<Hero2DFallback />}>
        <LazyHeroScene />
      </Suspense>
    </ThreeErrorBoundary>
  );
}

export function InteractiveScanning3D({ progress, stage }: { progress: number; stage: string }) {
  const webgl = useWebGLSupport();
  const reduced = useReducedMotion();
  if (!webgl || reduced) return <Scanning2DFallback progress={progress} stage={stage} />;
  return (
    <ThreeErrorBoundary fallback={<Scanning2DFallback progress={progress} stage={stage} />}>
      <Suspense fallback={<Scanning2DFallback progress={progress} stage={stage} />}>
        <LazyScanScene progress={progress} stage={stage} />
      </Suspense>
    </ThreeErrorBoundary>
  );
}

export function InteractiveDashboardOrb3D({ score, color }: { score: number; color: string }) {
  const webgl = useWebGLSupport();
  const reduced = useReducedMotion();
  if (!webgl || reduced) return <Orb2DFallback score={score} color={color} />;
  return (
    <ThreeErrorBoundary fallback={<Orb2DFallback score={score} color={color} />}>
      <Suspense fallback={<Orb2DFallback score={score} color={color} />}>
        <LazyOrbScene score={score} color={color} />
      </Suspense>
    </ThreeErrorBoundary>
  );
}
