import { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

function SimilarityOrbMesh({ color }: { color: string }) {
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (outerRef.current) {
      outerRef.current.rotation.x = t * 0.45;
      outerRef.current.rotation.y = t * 0.65;
    }
    if (innerRef.current) {
      innerRef.current.rotation.y = -t * 0.4;
    }
  });

  return (
    <group>
      <mesh ref={innerRef}>
        <icosahedronGeometry args={[0.78, 1]} />
        <meshStandardMaterial color={color} wireframe emissive={color} emissiveIntensity={0.65} />
      </mesh>
      <mesh ref={outerRef}>
        <torusGeometry args={[1.18, 0.045, 16, 80]} />
        <meshStandardMaterial color="#a78bfa" emissive="#7c3aed" emissiveIntensity={0.8} />
      </mesh>
    </group>
  );
}

export default function DashboardOrb3D({ score, color }: { score: number; color: string }) {
  return (
    <div className="relative w-full h-48 rounded-2xl overflow-hidden border border-purple-500/25 bg-[#080d24]">
      <Canvas camera={{ position: [0, 0, 3.2], fov: 45 }} dpr={[1, 1.5]}>
        <ambientLight intensity={0.75} />
        <pointLight position={[3, 3, 3]} intensity={1.2} color="#60a5fa" />
        <SimilarityOrbMesh color={color} />
      </Canvas>
      <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
        <span className="text-2xl font-extrabold text-white drop-shadow">{score.toFixed(1)}%</span>
        <span className="text-[10px] uppercase tracking-widest text-slate-300">Avg Similarity</span>
      </div>
    </div>
  );
}
