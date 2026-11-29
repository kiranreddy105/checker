import { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';

function ScannerRig({ progress }: { progress: number }) {
  const ringRef = useRef<THREE.Mesh>(null);
  const beamRef = useRef<THREE.Mesh>(null);
  const docRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 1.4;
      ringRef.current.rotation.y = Math.sin(t * 0.7) * 0.3;
    }
    if (beamRef.current) {
      beamRef.current.position.y = Math.sin(t * 2.6) * 0.95;
    }
    if (docRef.current) {
      docRef.current.rotation.y = Math.sin(t * 0.6) * 0.35;
    }
  });

  const ringColor = progress >= 100 ? '#22c55e' : '#38bdf8';

  return (
    <group>
      <group ref={docRef}>
        <RoundedBox args={[1.4, 1.9, 0.08]} radius={0.06}>
          <meshStandardMaterial color="#172050" metalness={0.35} roughness={0.35} emissive="#312e81" emissiveIntensity={0.4} />
        </RoundedBox>
        <mesh ref={beamRef} position={[0, 0, 0.08]}>
          <boxGeometry args={[1.65, 0.04, 0.04]} />
          <meshBasicMaterial color="#22d3ee" />
        </mesh>
      </group>

      <mesh ref={ringRef} rotation={[Math.PI / 2.2, 0, 0]}>
        <torusGeometry args={[1.5, 0.03, 16, 90]} />
        <meshStandardMaterial color={ringColor} emissive={ringColor} emissiveIntensity={0.9} />
      </mesh>
    </group>
  );
}

export default function ScanningDocument3D({ progress, stage }: { progress: number; stage: string }) {
  return (
    <div className="relative w-full h-64 rounded-2xl overflow-hidden border border-blue-500/30 bg-[#060a1d]">
      <Canvas camera={{ position: [0, 0.3, 4.2], fov: 45 }} dpr={[1, 1.5]}>
        <ambientLight intensity={0.7} />
        <pointLight position={[3, 4, 4]} intensity={1.3} color="#818cf8" />
        <pointLight position={[-3, -2, 3]} intensity={1.0} color="#22d3ee" />
        <ScannerRig progress={progress} />
      </Canvas>
      <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between text-xs bg-[#090e27]/85 backdrop-blur px-3.5 py-2 rounded-xl border border-purple-500/25">
        <span className="text-blue-200 font-semibold capitalize">Stage: {stage.replace(/_/g, ' ')}</span>
        <span className="font-mono text-cyan-300">{progress}%</span>
      </div>
    </div>
  );
}
